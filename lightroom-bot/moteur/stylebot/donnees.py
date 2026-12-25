"""Chargement d'une extraction, tri des photos et regroupement par séance."""

from __future__ import annotations

import json
import os
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

from . import image

SESSION_GAP = 4 * 3600  # secondes sans photo avant de compter une nouvelle séance
CACHE_VERSION = 1

# Curseurs qui dépendent de la photo : ce sont eux que le modèle apprend.
COMMON = ["Exposure2012", "Contrast2012", "Highlights2012", "Shadows2012",
          "Whites2012", "Blacks2012", "Texture", "Clarity2012", "Dehaze",
          "Vibrance", "Saturation"]
WHITE_BALANCE = {"raw": ["Temperature", "Tint"],
                 "rendu": ["IncrementalTemperature", "IncrementalTint"]}


def targets(kind: str) -> list[str]:
    return COMMON + WHITE_BALANCE[kind]


@dataclass
class Photo:
    id: str
    path: str
    settings: dict
    capture_time: float | None = None
    iso: float | None = None
    mask_count: int = 0
    session: str = ""
    measures: dict[str, float] = field(default_factory=dict)

    @property
    def kind(self) -> str:
        return "raw" if image.is_raw(self.path) else "rendu"


def write_json(path: str | Path, data) -> None:
    """Écrit d'un bloc : une interruption ne laisse pas de fichier tronqué."""
    path = Path(path)
    temp = path.with_name(path.name + ".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(temp, path)


def assign_sessions(photos: list[Photo]) -> None:
    dated = sorted((p for p in photos if p.capture_time is not None),
                   key=lambda p: p.capture_time)
    number, last = 0, None
    for p in dated:
        if last is None or p.capture_time - last > SESSION_GAP:
            number += 1
        p.session, last = f"séance {number}", p.capture_time
    for p in photos:
        if p.capture_time is None:
            p.session = f"dossier {Path(p.path).parent}"


def exclusion(p: Photo) -> str | None:
    """Raison d'écarter une photo de l'apprentissage, ou None."""
    s = p.settings
    if "Exposure2012" not in s:
        return "ancienne version de traitement"
    if s.get("ConvertToGrayscale"):
        return "noir et blanc"
    custom_wb = s.get("WhiteBalance") not in (None, "As Shot")
    moved = any(s.get(k) for k in COMMON + WHITE_BALANCE["rendu"])
    if not moved and not custom_wb:
        return "non retouchée"
    return None


def load(path: str | Path, progress: Callable[[int, int], None] | None = None
         ) -> tuple[list[Photo], list[tuple[str, str]]]:
    """Lit l'extraction et mesure chaque image. Renvoie les photos et les erreurs."""
    path = Path(path)
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or data.get("version") != 1:
        raise ValueError("Ce fichier n'est pas une extraction StyleBot reconnue.")
    photos = [Photo(id=str(d["id"]), path=d["path"], settings=d.get("settings") or {},
                    capture_time=d.get("captureTime"), iso=d.get("iso"),
                    mask_count=d.get("maskCount") or 0) for d in data["photos"]]
    assign_sessions(photos)

    cache_path = path.with_suffix(".cache.json")
    cache = {}
    try:
        stored = json.loads(cache_path.read_text(encoding="utf-8"))
        if stored.get("version") == CACHE_VERSION:
            cache = stored["mesures"]
    except (OSError, ValueError):
        pass

    kept, errors, fresh = [], [], {}
    for i, p in enumerate(photos, 1):
        try:
            stat = os.stat(p.path)
            key = f"{p.path}|{stat.st_size}|{stat.st_mtime_ns}|{p.iso}"
            if key not in cache:
                rgb, balance = image.load(p.path)
                cache[key] = image.measure(rgb, balance, p.iso)
            p.measures = fresh[key] = cache[key]
            kept.append(p)
        except Exception as e:  # un fichier illisible ne doit pas arrêter le lot
            errors.append((p.path, "fichier introuvable"
                           if isinstance(e, FileNotFoundError) else f"illisible ({e})"))
        if progress:
            progress(i, len(photos))
    write_json(cache_path, {"version": CACHE_VERSION, "mesures": fresh})
    return kept, errors


def for_learning(photos: list[Photo]) -> tuple[list[Photo], Counter]:
    kept, reasons = [], Counter()
    for p in photos:
        reason = exclusion(p)
        if reason:
            reasons[reason] += 1
        else:
            kept.append(p)
    return kept, reasons
