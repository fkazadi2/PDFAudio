import json

import numpy as np
import pytest
from PIL import Image

from stylebot import cli, donnees, image, modele


def make_export(folder, sessions=10, per_session=12, seed=1):
    """Photos fictives dont la retouche suit une règle connue."""
    rng = np.random.default_rng(seed)
    photos = []
    for s in range(sessions):
        ambiance = rng.uniform(-1.5, 1.5)
        for i in range(per_session):
            ev = ambiance + rng.normal(0, 0.4)
            texture = rng.uniform(0.05, 0.45, (60, 90, 1)) * np.array([1, 0.95, 0.9])
            srgb = np.clip(texture * 2.0**ev, 0, 1) ** (1 / 2.2)
            path = folder / f"s{s}_{i}.jpg"
            Image.fromarray((srgb * 255).astype(np.uint8)).save(path, quality=95)
            photos.append({
                "id": f"{s}-{i}", "path": str(path), "format": "JPG",
                "captureTime": s * 86400 + i * 60, "iso": 200, "maskCount": 0,
                "settings": {"Exposure2012": round(-ev * 0.8 + rng.normal(0, 0.05), 2),
                             "Contrast2012": 10, "Vibrance": int(rng.integers(5, 25)),
                             "GrainAmount": 20, "CropLeft": 0.1,
                             "WhiteBalance": "As Shot"}})
    out = folder / "lot.export.json"
    out.write_text(json.dumps({"version": 1, "photos": photos}))
    return out


@pytest.fixture(scope="module")
def export(tmp_path_factory):
    return make_export(tmp_path_factory.mktemp("lot"))


def test_mesure_suit_la_lumiere():
    dark, bright = (image.measure(np.full((40, 60, 3), v, np.float32)) for v in (0.15, 0.9))
    assert dark["p50"] < bright["p50"]
    assert "sombre" in image.diagnose(dark, False)
    assert "claire" in image.diagnose(bright, False)
    assert image.diagnose(image.measure(np.full((40, 60, 3), 0.5, np.float32)), False) == []


def test_contre_jour_et_dominante():
    img = np.full((40, 60, 3), 0.85, np.float32)
    img[10:30, 15:45] = 0.2
    assert "contre-jour possible" in image.diagnose(image.measure(img), False)
    warm = np.full((40, 60, 3), (0.8, 0.5, 0.25), np.float32)
    assert "dominante chaude possible" in image.diagnose(image.measure(warm), False)


def test_seances_separees_par_le_temps(export):
    photos, errors = donnees.load(export)
    assert not errors
    assert len({p.session for p in photos}) == 10


def test_exclusions():
    def reason(**s):
        return donnees.exclusion(donnees.Photo("1", "a.nef", s))
    assert reason() == "ancienne version de traitement"
    assert reason(Exposure2012=0, WhiteBalance="As Shot") == "non retouchée"
    assert reason(Exposure2012=1, ConvertToGrayscale=True) == "noir et blanc"
    assert reason(Exposure2012=0, WhiteBalance="Custom") is None
    assert reason(Exposure2012=0.5) is None


def test_decoupage_sans_fuite(export):
    learn, test = modele.split(donnees.load(export)[0])
    assert not {p.session for p in learn} & {p.session for p in test}
    assert len(test) >= 24


def test_apprend_la_regle_et_ignore_le_hasard(export):
    c = modele.evaluate(donnees.load(export)[0])["rendu"]["curseurs"]
    assert c["Exposure2012"]["ecart"] < c["Exposure2012"]["ecart_preset"] / 3
    assert c["Contrast2012"]["methode"] == "médiane"
    assert c["Contrast2012"]["ecart"] == 0
    # Vibrance est aléatoire : le modèle ne doit pas faire pire qu'un preset.
    assert c["Vibrance"]["ecart"] <= c["Vibrance"]["ecart_preset"] * 1.15


def test_commandes_de_bout_en_bout(export, tmp_path, capsys):
    model, out = tmp_path / "m.modele.json", tmp_path / "p.propositions.json"
    for argv in (["analyser", export], ["tester", export],
                 ["entrainer", export, "--modele", model],
                 ["proposer", export, "--modele", model, "--sortie", out]):
        assert cli.main([str(a) for a in argv]) == 0, capsys.readouterr().err
    photos = json.loads(out.read_text())["photos"]
    assert len(photos) == 120
    settings = photos[0]["reglages"]
    assert settings["GrainAmount"] == 20
    assert "CropLeft" not in settings


def test_photo_inconnue_a_verifier(export):
    photos, _ = donnees.load(export)
    model = modele.train(photos)["rendu"]
    rng = np.random.default_rng(0)
    odd = donnees.Photo("x", "x.jpg", {}, measures=image.measure(
        rng.choice([0.0, 1.0], (40, 60, 3)).astype(np.float32), iso=25600))
    guess = model.predict([odd])[0]
    assert not guess["fiable"]
    assert guess["reglages"]["Contrast2012"] == 10


def test_une_seule_seance_jamais_fiable(tmp_path):
    photos, _ = donnees.load(make_export(tmp_path, sessions=1, per_session=30))
    model = modele.train(photos)["rendu"]
    assert not any(g["fiable"] for g in model.predict(photos))


def test_fichier_manquant_ou_abime(tmp_path):
    export = make_export(tmp_path, sessions=1, per_session=3)
    (tmp_path / "s0_0.jpg").unlink()
    (tmp_path / "s0_1.jpg").write_bytes(b"pas une image")
    photos, errors = donnees.load(export)
    assert len(photos) == 1
    assert len(errors) == 2


def test_raw_dng(tmp_path):
    """Un RAW doit garder son exposition réelle et la balance du boîtier."""
    tifffile = pytest.importorskip("tifffile")

    def ev(level):
        path = tmp_path / f"{level}.dng"
        data = np.full((400, 600), level, np.uint16)
        tifffile.imwrite(path, data, photometric=32803, extratags=[
            (33421, 3, 2, (2, 2), True), (33422, 1, 4, bytes([0, 1, 1, 2]), True),
            (50706, 1, 4, bytes([1, 4, 0, 0]), True), (50708, 2, 0, "Test", True),
            (50714, 3, 1, 0, True), (50717, 4, 1, 16383, True),
            (50721, 10, 9, (1, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 1, 1), True),
            (50728, 5, 3, (1, 2, 1, 1, 2, 3), True)])
        rgb, balance = image.load(path)
        assert balance == pytest.approx((1.0, np.log2(1.5)), abs=0.05)
        return image.measure(rgb, balance)["ev_moyen"]

    assert image.is_raw("a.CR3") and not image.is_raw("a.JPG")
    assert ev(4000) - ev(2000) == pytest.approx(1.0, abs=0.15)
