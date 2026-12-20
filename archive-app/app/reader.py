"""Read DataMatrix / QR labels from one photo of 1-10 slides or blocks.

Two engines, used together when both are available:
  1. zxing-cpp on the whole photo: finds codes that are sharp and large enough. Always on.
  2. the SlideQR corner model (V1, YOLO-pose, 4 corners per code), loaded only when
     ARCHIVE_MODEL points at trained weights. It also finds codes zxing cannot read; each
     one is straightened with its 4 corners and read again. A code it finds but still
     cannot read is returned as "unread" with its place in the photo, so the archivist
     can scan or type just that one.

Photos are read in memory and never written to disk or the database.
"""
from __future__ import annotations

import os
import threading

import cv2
import numpy as np
import zxingcpp

from .ids import parse_cases

FORMATS = [zxingcpp.BarcodeFormat.DataMatrix, zxingcpp.BarcodeFormat.QRCode]
MAX_SIDE = 4000          # larger photos are shrunk first: a phone photo is ~4000 px, more only costs time
PATCH, QUIET = 160, 32   # straightened code size and white margin, in pixels

_model = None
_model_err = None
_model_lock = threading.Lock()   # one photo at a time through the model: it is not thread-safe


def _load_model():
    """Load the corner model once, on first use. Returns None when not configured or not loadable."""
    global _model, _model_err
    path = os.environ.get("ARCHIVE_MODEL")
    if not path or _model is not None or _model_err:
        return _model
    try:
        from ultralytics import YOLO  # heavy import: only when a model is configured
        _model = YOLO(path)
    except Exception as e:  # a missing or broken model must not take the website down
        _model_err = f"{type(e).__name__}: {e}"
    return _model


def status() -> dict:
    m = _load_model()
    return {"zxing": True, "model": os.path.basename(os.environ["ARCHIVE_MODEL"]) if m else None,
            "model_error": _model_err}


def decode_image(data: bytes):
    img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)  # applies the phone's EXIF rotation
    if img is None:
        return None
    h, w = img.shape[:2]
    if max(h, w) > MAX_SIDE:
        s = MAX_SIDE / max(h, w)
        img = cv2.resize(img, (round(w * s), round(h * s)), interpolation=cv2.INTER_AREA)
    return img


def _quad(pos) -> list[list[float]]:
    return [[float(p.x), float(p.y)] for p in (pos.top_left, pos.top_right, pos.bottom_right, pos.bottom_left)]


def _straighten(gray, quad) -> np.ndarray:
    """Warp the 4 corners to an upright square with a white margin, as zxing expects."""
    dst = np.float32([[QUIET, QUIET], [QUIET + PATCH, QUIET], [QUIET + PATCH, QUIET + PATCH], [QUIET, QUIET + PATCH]]) - 0.5
    H = cv2.getPerspectiveTransform(np.float32(quad) - 0.5, dst)  # model corners use the pixel-edge convention
    size = PATCH + 2 * QUIET
    return cv2.warpPerspective(gray, H, (size, size), flags=cv2.INTER_LINEAR,
                               borderMode=cv2.BORDER_CONSTANT, borderValue=255)


def _inside(pt, quad) -> bool:
    return cv2.pointPolygonTest(np.float32(quad), (float(pt[0]), float(pt[1])), False) >= 0


def _model_quads(img) -> list[list[list[float]]]:
    m = _load_model()
    if m is None:
        return []
    with _model_lock:
        r = m.predict(img, imgsz=int(os.environ.get("ARCHIVE_MODEL_IMGSZ", "1280")), conf=0.25, max_det=30, verbose=False)[0]
    if r.keypoints is None or len(r.boxes) == 0:
        return []
    return r.keypoints.data.cpu().numpy()[..., :2].tolist()


def read(img) -> dict:
    """All codes in the photo, left to right then top to bottom, plus the places that could not be read."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    found = []
    for r in zxingcpp.read_barcodes(gray, formats=FORMATS):
        if r.text:
            found.append({"text": r.text, "quad": _quad(r.position), "via": "zxing"})
    unread = []
    for q in _model_quads(img):
        centre = np.mean(q, axis=0)
        if any(_inside(centre, f["quad"]) for f in found):
            continue  # zxing already read this one
        res = zxingcpp.read_barcodes(_straighten(gray, q), formats=FORMATS)
        if res and res[0].text:
            found.append({"text": res[0].text, "quad": q, "via": "model"})
        else:
            unread.append({"quad": q})

    def order(item):  # rows of slides: sort by row band first, then left to right
        c = np.mean(item["quad"], axis=0)
        return (round(c[1] / (img.shape[0] / 6)), c[0])

    found.sort(key=order)
    unread.sort(key=order)
    seen, codes = set(), []
    for f in found:
        cases = parse_cases(f["text"], default_prefix="S")
        f["case_no"] = cases[0] if cases else None
        key = f["case_no"] or f["text"]
        if key in seen:
            continue  # the same label read twice
        seen.add(key)
        codes.append(f)
    for i, u in enumerate(unread, 1):
        u["n"] = i
    h, w = img.shape[:2]
    return {"width": w, "height": h, "codes": codes, "unread": unread, "engine": status()}
