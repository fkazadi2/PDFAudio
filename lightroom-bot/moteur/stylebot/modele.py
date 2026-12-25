"""Apprentissage du style, pensé pour quelques centaines de photos.

- Base : les réglages presque toujours identiques (courbe, grain, couleurs…).
- Curseurs variables : pour chacun, on garde la méthode qui se trompe le moins
  sur des séances non vues, parmi la médiane, les photos proches et une
  régression linéaire. Si rien ne bat la médiane, on garde la médiane.
"""

from __future__ import annotations

import json
import re
from collections import Counter
from pathlib import Path

import numpy as np

from .donnees import Photo, targets, write_json
from .image import FEATURES

NEIGHBOURS = 7
RIDGE = 10.0
MIN_PHOTOS = 20
MIN_GAIN = 0.03  # gain minimal sur la médiane pour préférer un modèle
BASE_SHARE = 0.8

# Seuls les réglages de style : jamais le recadrage, les masques ou l'optique.
BASE_KEYS = re.compile(
    r"^(Hue|Saturation|Luminance)Adjustment|^SplitToning|^ColorGrade|^Parametric"
    r"|^ToneCurve(PV2012|Name2012)|^Sharp|^LuminanceSmoothing|^LuminanceNoise"
    r"|^ColorNoise|^Grain|^PostCropVignette|^CameraProfile$")


def base_style(photos: list[Photo]) -> dict:
    """Valeurs partagées par au moins 80 % des photos."""
    base = {}
    for key in sorted({k for p in photos for k in p.settings if BASE_KEYS.match(k)}):
        counts = Counter(json.dumps(p.settings.get(key)) for p in photos)
        value, n = counts.most_common(1)[0]
        if value != "null" and n >= BASE_SHARE * len(photos):
            base[key] = json.loads(value)
    return base


def _encode(name: str, y):
    # La température se perçoit en proportions : 200 K comptent plus à 3000 K.
    return np.log2(y) if name == "Temperature" else y


def _decode(name: str, y):
    return np.exp2(y) if name == "Temperature" else y


def _distances(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    return np.sqrt(((a[:, None, :] - b[None, :, :]) ** 2).mean(axis=2))


def _median(_x, y, q):
    return np.full(len(q), np.median(y))


def _knn(x, y, q):
    d = _distances(q, x)
    near = np.argsort(d, axis=1, kind="stable")[:, :NEIGHBOURS]
    weight = 1 / (np.take_along_axis(d, near, 1) + 0.1)
    return (weight * y[near]).sum(1) / weight.sum(1)


def _ridge(x, y, q):
    mx, my = x.mean(0), y.mean()
    xc = x - mx
    w = np.linalg.solve(xc.T @ xc + RIDGE * np.eye(x.shape[1]), xc.T @ (y - my))
    return my + (q - mx) @ w


METHODS = {"médiane": _median, "photos proches": _knn, "régression": _ridge}


def _choose(name, x, y, sessions) -> str:
    names = sorted(set(sessions))
    if len(names) < 2 or len(y) < MIN_PHOTOS or np.ptp(y) == 0:
        return "médiane"
    order = np.random.default_rng(0).permutation(len(names))
    folds = {names[s]: i % min(5, len(names)) for i, s in enumerate(order)}
    fold = np.array([folds[s] for s in sessions])
    errors = {m: [] for m in METHODS}
    for f in np.unique(fold):
        train, test = fold != f, fold == f
        for m, fn in METHODS.items():
            guess = np.clip(fn(x[train], y[train], x[test]), y[train].min(), y[train].max())
            errors[m].extend(np.abs(guess - y[test]))
    mean = {m: float(np.mean(e)) for m, e in errors.items()}
    best = min(mean, key=mean.get)
    return best if mean[best] < mean["médiane"] * (1 - MIN_GAIN) else "médiane"


class KindModel:
    """Modèle d'un type de fichier : RAW ou rendu (JPEG, TIFF)."""

    def __init__(self, state: dict):
        self.state = state
        self.fill = np.array(state["remplissage"])
        self.mean = np.array(state["moyenne"])
        self.scale = np.array(state["echelle"])
        self.x = np.array(state["x"])

    @staticmethod
    def _matrix(photos: list[Photo]) -> np.ndarray:
        return np.array([[p.measures[f] if p.measures[f] is not None else np.nan
                          for f in FEATURES] for p in photos], dtype=float)

    def _scale(self, matrix: np.ndarray) -> np.ndarray:
        return (np.where(np.isnan(matrix), self.fill, matrix) - self.mean) / self.scale

    @classmethod
    def fit(cls, photos: list[Photo], kind: str) -> "KindModel":
        raw = cls._matrix(photos)
        fill = np.array([np.median(c[~np.isnan(c)]) if (~np.isnan(c)).any() else 0.0
                         for c in raw.T])
        full = np.where(np.isnan(raw), fill, raw)
        std = full.std(0)
        model = cls({"remplissage": fill.tolist(), "moyenne": full.mean(0).tolist(),
                     "echelle": np.where(std < 1e-6, 1.0, std).tolist(), "x": []})
        x = model._scale(raw)
        model.x = x
        sessions = np.array([p.session for p in photos])

        curseurs = {}
        for name in targets(kind):
            rows = [i for i, p in enumerate(photos)
                    if isinstance(p.settings.get(name), (int, float))
                    and (name != "Temperature" or p.settings[name] > 0)]
            if not rows:
                continue
            y = _encode(name, np.array([photos[i].settings[name] for i in rows], float))
            curseurs[name] = {"methode": _choose(name, x[rows], y, sessions[rows]),
                              "lignes": rows, "y": y.tolist()}

        # Distance habituelle à des photos d'AUTRES séances : au-delà, terrain inconnu.
        d = _distances(x, x)
        typical = []
        for i in range(len(photos)):
            other = np.sort(d[i][sessions != sessions[i]])[:NEIGHBOURS]
            if len(other) == NEIGHBOURS:
                typical.append(other.mean())
        model.state.update(
            x=x.tolist(), curseurs=curseurs, base=base_style(photos),
            distance_max=float(np.percentile(typical, 95)) if typical else 0.0,
            photos=len(photos), seances=len(set(sessions)))
        return model

    def predict(self, photos: list[Photo]) -> list[dict]:
        if not photos:
            return []
        q = self._scale(self._matrix(photos))
        near = np.sort(_distances(q, self.x), axis=1)[:, :NEIGHBOURS].mean(1)
        known = near <= self.state["distance_max"]
        columns = {}
        for name, c in self.state["curseurs"].items():
            y, x = np.array(c["y"]), self.x[c["lignes"]]
            guess = METHODS[c["methode"]](x, y, q)
            # Jamais hors de ce que le photographe fait réellement.
            guess = np.clip(guess, *np.percentile(y, [1, 99]))
            columns[name] = _decode(name, np.where(known, guess, np.median(y)))
        return [{"reglages": {n: _round(n, v[i]) for n, v in columns.items()},
                 "fiable": bool(known[i])} for i in range(len(photos))]


def _round(name: str, value: float):
    if name == "Exposure2012":
        return round(float(value), 2)
    if name == "Temperature":
        return int(round(value / 50) * 50)
    return int(round(value))


def train(photos: list[Photo]) -> dict[str, KindModel]:
    models = {}
    for kind in ("raw", "rendu"):
        subset = [p for p in photos if p.kind == kind]
        if len(subset) >= MIN_PHOTOS:
            models[kind] = KindModel.fit(subset, kind)
    return models


def save(models: dict[str, KindModel], path: str | Path) -> None:
    write_json(path, {"version": 1, "mesures": FEATURES,
                      "types": {k: m.state for k, m in models.items()}})


def load(path: str | Path) -> dict[str, KindModel]:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    if data.get("version") != 1 or data.get("mesures") != FEATURES:
        raise ValueError("Modèle incompatible avec cette version : relancez « entrainer ».")
    return {k: KindModel(s) for k, s in data["types"].items()}


# --- Test à l'aveugle ---------------------------------------------------------

TOLERANCE = {"Exposure2012": 0.25, "Temperature": 300}


def split(photos: list[Photo], share=0.2, seed=0) -> tuple[list[Photo], list[Photo]]:
    """Met de côté des séances ENTIÈRES, soit au moins `share` des photos."""
    sessions = sorted({p.session for p in photos})
    if len(sessions) < 3:
        raise ValueError("Il faut au moins 3 séances différentes pour un test honnête.")
    held, count = set(), 0
    for i in np.random.default_rng(seed).permutation(len(sessions)):
        if count >= share * len(photos) or len(held) >= len(sessions) - 2:
            break
        held.add(sessions[i])
        count += sum(p.session == sessions[i] for p in photos)
    return ([p for p in photos if p.session not in held],
            [p for p in photos if p.session in held])


def evaluate(photos: list[Photo]) -> dict[str, dict]:
    """Écart moyen du modèle, comparé à un preset unique (la médiane)."""
    out = {}
    for kind in ("raw", "rendu"):
        subset = [p for p in photos if p.kind == kind]
        if len(subset) < MIN_PHOTOS:
            continue
        learn, test = split(subset)
        if len(learn) < MIN_PHOTOS:
            raise ValueError("Trop peu de photos restantes pour l'apprentissage.")
        model = KindModel.fit(learn, kind)
        guesses = model.predict(test)
        lines = {}
        for name, c in model.state["curseurs"].items():
            pairs = [(g["reglages"][name], p.settings[name]) for g, p in zip(guesses, test)
                     if isinstance(p.settings.get(name), (int, float))]
            if not pairs:
                continue
            guess, truth = np.array(pairs, float).T
            preset = _decode(name, np.median(c["y"]))
            gap = np.abs(guess - truth)
            lines[name] = {"methode": c["methode"], "ecart": float(gap.mean()),
                           "ecart_preset": float(np.abs(preset - truth).mean()),
                           "proches": float((gap <= TOLERANCE.get(name, 10)).mean())}
        out[kind] = {"apprentissage": len(learn), "test": len(test),
                     "seances_test": len({p.session for p in test}),
                     "a_verifier": sum(not g["fiable"] for g in guesses),
                     "curseurs": lines}
    return out
