"""Commandes : analyser, tester, entrainer, proposer."""

from __future__ import annotations

import argparse
import sys
from collections import Counter
from pathlib import Path

import numpy as np

from . import donnees, image, modele


def _progress(done: int, total: int) -> None:
    if sys.stderr.isatty():
        print(f"\rLecture des photos : {done}/{total}", end="\n" if done == total else "",
              file=sys.stderr, flush=True)


def _load(path: str):
    photos, errors = donnees.load(path, _progress)
    if errors:
        print(f"{len(errors)} photo(s) non lue(s) :")
        for name, reason in errors[:10]:
            print(f"  - {name} : {reason}")
        if len(errors) > 10:
            print(f"  … et {len(errors) - 10} autre(s)")
    return photos


def _learning(path: str):
    kept, reasons = donnees.for_learning(_load(path))
    for reason, n in reasons.items():
        print(f"{n} photo(s) écartée(s) : {reason}")
    if not kept:
        raise ValueError("Aucune photo retouchée utilisable.")
    return kept


def analyser(args) -> None:
    photos = _load(args.extraction)
    if not photos:
        raise ValueError("Aucune photo lisible.")
    kept, reasons = donnees.for_learning(photos)
    print(f"\n{len(photos)} photo(s) lue(s), {len(kept)} utilisable(s) pour apprendre")
    for reason, n in reasons.items():
        print(f"  - {n} écartée(s) : {reason}")

    print("\nLumière de départ")
    flags = Counter(f for p in photos for f in image.diagnose(p.measures, p.kind == "raw"))
    for flag, n in flags.most_common():
        print(f"  - {flag} : {n}")
    if not flags:
        print("  - aucun problème signalé")

    for kind, label in (("raw", "RAW"), ("rendu", "JPEG/TIFF")):
        subset = [p for p in kept if p.kind == kind]
        if not subset:
            continue
        sizes = Counter(p.session for p in subset)
        print(f"\nStyle {label} : {len(subset)} photo(s), {len(sizes)} séance(s), "
              f"{sum(p.mask_count > 0 for p in subset)} avec masques")
        for name in donnees.targets(kind):
            v = [p.settings[name] for p in subset
                 if isinstance(p.settings.get(name), (int, float))]
            if v:
                lo, mid, hi = np.percentile(v, [10, 50, 90])
                print(f"  {name:<24} habituel {mid:>7.6g}   de {lo:.6g} à {hi:.6g}")
        base = modele.base_style(subset)
        print(f"  Réglages constants : {len(base)}")
        if len(subset) < 200:
            print("  ! Moins de 200 photos : résultats fragiles.")
        if len(sizes) < 8:
            print("  ! Moins de 8 séances : le style risque de mal se généraliser.")
        if max(sizes.values()) > len(subset) / 2:
            print("  ! Une seule séance fournit plus de la moitié des photos.")


def tester(args) -> None:
    results = modele.evaluate(_learning(args.extraction))
    if not results:
        raise ValueError(f"Il faut au moins {modele.MIN_PHOTOS} photos du même type.")
    for kind, r in results.items():
        print(f"\nTest à l'aveugle ({kind}) : appris sur {r['apprentissage']} photos, "
              f"testé sur {r['test']} photos de {r['seances_test']} séance(s) non vue(s)")
        print(f"{'Curseur':<24}{'Écart bot':>10}{'Écart preset':>14}{'Proches':>9}  Méthode")
        for name, c in r["curseurs"].items():
            print(f"{name:<24}{c['ecart']:>10.2f}{c['ecart_preset']:>14.2f}"
                  f"{c['proches']:>8.0%}  {c['methode']}")
        print(f"Photos classées « à vérifier » : {r['a_verifier']}")
    print("\n« Proches » : à 0,25 IL, 300 K ou 10 points au plus de son réglage.")


def entrainer(args) -> None:
    models = modele.train(_learning(args.extraction))
    if not models:
        raise ValueError(f"Il faut au moins {modele.MIN_PHOTOS} photos du même type.")
    modele.save(models, args.modele)
    for kind, m in models.items():
        print(f"{kind} : {m.state['photos']} photos, {m.state['seances']} séance(s)")
    print(f"Modèle enregistré : {args.modele}")


def proposer(args) -> None:
    models = modele.load(args.modele)
    photos = _load(args.extraction)
    out = []
    for kind, m in models.items():
        subset = [p for p in photos if p.kind == kind]
        for p, g in zip(subset, m.predict(subset)):
            out.append({"id": p.id, "path": p.path,
                        "statut": "proposée" if g["fiable"] else "à vérifier",
                        "lumiere": image.diagnose(p.measures, kind == "raw"),
                        "reglages": {**m.state["base"], **g["reglages"]}})
    missing = sum(p.kind not in models for p in photos)
    if missing:
        print(f"{missing} photo(s) sans proposition : type de fichier jamais appris.")
    donnees.write_json(args.sortie, {"version": 1, "photos": out})
    print(f"{len(out)} proposition(s), dont "
          f"{sum(o['statut'] == 'à vérifier' for o in out)} à vérifier : {args.sortie}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="stylebot", description=__doc__)
    sub = parser.add_subparsers(required=True)
    for fn, text in ((analyser, "décrit la lumière et le style"),
                     (tester, "mesure la qualité sur des séances non vues"),
                     (entrainer, "crée le modèle de style"),
                     (proposer, "calcule des réglages pour d'autres photos")):
        cmd = sub.add_parser(fn.__name__, help=text)
        cmd.add_argument("extraction", type=Path, help="fichier JSON créé par le plugin")
        if fn in (entrainer, proposer):
            cmd.add_argument("--modele", type=Path, default=Path("style.modele.json"))
        if fn is proposer:
            cmd.add_argument("--sortie", type=Path, default=Path("lot.propositions.json"))
        cmd.set_defaults(run=fn)
    args = parser.parse_args(argv)
    try:
        args.run(args)
    except (OSError, ValueError) as e:
        print(f"Erreur : {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
