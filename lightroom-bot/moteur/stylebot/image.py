"""Lecture de l'image de départ et mesure de sa lumière.

On lit le fichier d'origine : Lightroom n'y applique jamais ses réglages, c'est
donc bien l'image « avant retouche ».
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

RENDERED = {".jpg", ".jpeg", ".tif", ".tiff", ".png"}
SIZE = 384  # côté long, en pixels : suffisant pour mesurer la lumière

FEATURES = [
    "ev_moyen", "p01", "p05", "p25", "p50", "p75", "p95", "p99", "contraste",
    "brule", "bouche", "centre_bord", "haut_bas", "rouge_vert", "bleu_vert",
    "saturation", "bal_rouge", "bal_bleu", "iso",
]


def is_raw(path: str | Path) -> bool:
    return Path(path).suffix.lower() not in RENDERED


def load(path: str | Path) -> tuple[np.ndarray, tuple[float, float] | None]:
    """Renvoie l'image RVB (0 à 1) et, pour un RAW, la balance du boîtier."""
    if is_raw(path):
        import rawpy

        with rawpy.imread(str(path)) as raw:
            wb = raw.camera_whitebalance
            # Sans luminosité automatique, sinon l'exposition réelle disparaît.
            rgb = raw.postprocess(half_size=True, use_camera_wb=True,
                                  no_auto_bright=True, output_bps=8)
        img = Image.fromarray(rgb)
        balance = None
        if len(wb) >= 3 and min(wb[:3]) > 0:
            balance = (float(np.log2(wb[0] / wb[1])), float(np.log2(wb[2] / wb[1])))
    else:
        with Image.open(path) as source:
            img = ImageOps.exif_transpose(source).convert("RGB")
        balance = None
    img.thumbnail((SIZE, SIZE), Image.Resampling.BOX)
    return np.asarray(img, dtype=np.float32) / 255.0, balance


def measure(rgb: np.ndarray, balance=None, iso=None) -> dict[str, float]:
    linear = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    light = linear @ np.array([0.2126, 0.7152, 0.0722])
    # Luminosité perçue, 0 (noir) à 1 (blanc).
    tone = np.where(light > 0.008856, 1.16 * np.cbrt(light) - 0.16, 9.033 * light)
    p = np.percentile(tone, [1, 5, 25, 50, 75, 95, 99])

    h, w = tone.shape
    centre = np.zeros_like(tone, dtype=bool)
    centre[h // 4: h - h // 4, w // 4: w - w // 4] = True

    # Dominante : on écarte les extrêmes, dont la couleur n'est pas fiable.
    mid = (tone > 0.15) & (tone < 0.92)
    pixels = linear[mid] if mid.sum() > tone.size * 0.02 else linear.reshape(-1, 3)
    r, g, b = pixels.mean(axis=0) + 1e-4
    high, low = rgb.max(axis=2), rgb.min(axis=2)

    return {
        "ev_moyen": float(np.log2(light + 1e-3).mean()),
        **dict(zip(FEATURES[1:8], map(float, p))),
        "contraste": float(tone.std()),
        "brule": float((high >= 0.995).mean()),
        "bouche": float((high <= 0.02).mean()),
        "centre_bord": float(tone[centre].mean() - tone[~centre].mean()),
        "haut_bas": float(tone[: h // 2].mean() - tone[h // 2:].mean()),
        "rouge_vert": float(np.log2(r / g)),
        "bleu_vert": float(np.log2(b / g)),
        "saturation": float(((high - low) / (high + 1e-4)).mean()),
        "bal_rouge": balance[0] if balance else float("nan"),
        "bal_bleu": balance[1] if balance else float("nan"),
        "iso": float(np.log2(iso)) if iso and iso > 0 else float("nan"),
    }


def diagnose(m: dict[str, float], raw: bool) -> list[str]:
    """Signale les problèmes de lumière. Seuils de départ, à caler sur ses photos."""
    # Le rendu neutre d'un RAW est plus sombre que celui de Lightroom.
    shift = 0.12 if raw else 0.0
    out = []
    if m["p50"] < 0.30 - shift and m["p95"] < 0.80 - shift:
        out.append("sombre")
    if m["p50"] > 0.78 - shift:
        out.append("claire")
    if m["brule"] > 0.02:
        out.append("zones brûlées")
    if m["bouche"] > 0.10:
        out.append("ombres bouchées")
    if m["centre_bord"] < -0.18:
        out.append("contre-jour possible")
    warm = m["rouge_vert"] - m["bleu_vert"]
    if warm > 1.6:
        out.append("dominante chaude possible")
    elif warm < -0.8:
        out.append("dominante froide possible")
    if m["rouge_vert"] < -0.35 and m["bleu_vert"] < -0.35:
        out.append("dominante verte possible")
    return out
