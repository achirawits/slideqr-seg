"""Corner models: the code's 4 corners predicted directly instead of read off a mask.

V1 (single model)  YOLO-pose: one network gives the box and the 4 corners of every
                   code (and slide) in one forward pass, at network resolution.
V2 (two stage)     stage 1 = the V1 network, used only for its boxes; stage 2 = a small
                   CNN that finds the 4 corners again on a crop cut from the FULL
                   resolution image (not the 1280 px network input).

Both produce the same det records as the mask models (evaluation.det_to_record), with
the mask = the filled quad and `poly` = the 4 corners, so every model goes through
exactly the same scoring and decoding.
"""
import json
from pathlib import Path

import cv2
import numpy as np

from .evaluation import det_to_record
from .models import CLASSES

# ---------------------------------------------------------------- shared helpers


def canonical_quad(q):
    """Clockwise in image coordinates, starting at the corner with the smallest x + y
    (the same order evaluation.poly_to_quad gives)."""
    q = np.asarray(q, np.float64).reshape(4, 2)
    x, y = q[:, 0], q[:, 1]
    if np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)) < 0:
        q = q[::-1]
    return np.roll(q, -int(np.argmin(q.sum(1))), axis=0)


def quad_record(score, cls_name, quad, W, H):
    """Det record whose mask is the filled quad and whose contour is the quad itself."""
    m = np.zeros((H, W), np.uint8)
    q = np.asarray(quad, np.float64).reshape(4, 2)
    cv2.fillPoly(m, [np.round((q - 0.5) * 16).astype(np.int32)], 1, cv2.LINE_8, 4)
    rec = det_to_record(score, cls_name, m.astype(bool))
    rec["poly"] = q.copy()          # exact corners, not a contour traced from a raster
    rec["quad"] = q.copy()
    return rec


# ---------------------------------------------------------------- V1: pose labels


def write_pose_dataset(root, out=None, splits=("train", "val", "test", "test_handheld")):
    """YOLO-pose copy of a generated dataset: hard-linked images + labels
    `cls cx cy w h  x1 y1 v1 ... x4 y4 v4` (normalised). Box = visible (clipped) polygon,
    keypoints = the amodal corners in the label order (TL of the symbol, clockwise);
    corners outside the image get v = 0 (no loss). Ignored (iscrowd) instances are left
    out, as in the YOLO-seg labels."""
    import os
    root = Path(root)
    out = Path(out) if out else root / "pose"
    done = []
    for split in splits:
        ann = root / "annotations" / f"instances_{split}.json"
        if not ann.exists():
            continue
        data = json.loads(ann.read_text(encoding="utf-8"))
        by_img = {}
        for a in data["annotations"]:
            by_img.setdefault(a["image_id"], []).append(a)
        (out / "images" / split).mkdir(parents=True, exist_ok=True)
        (out / "labels" / split).mkdir(parents=True, exist_ok=True)
        for im in data["images"]:
            W, H = im["width"], im["height"]
            dst = out / "images" / split / im["file_name"]
            if not dst.exists():
                os.link(root / "images" / split / im["file_name"], dst)
            lines = []
            for a in by_img.get(im["id"], []):
                if a["iscrowd"]:
                    continue
                x, y, w, h = a["bbox"]
                x0, y0 = max(0.0, x), max(0.0, y)
                x1, y1 = min(W, x + w), min(H, y + h)
                if x1 - x0 < 1 or y1 - y0 < 1:
                    continue
                vals = [(x0 + x1) / 2 / W, (y0 + y1) / 2 / H, (x1 - x0) / W, (y1 - y0) / H]
                for cx, cy in np.asarray(a["corners"], float).reshape(4, 2):
                    inside = 0 <= cx <= W and 0 <= cy <= H
                    vals += [cx / W, cy / H, 2] if inside else [0, 0, 0]
                lines.append(f"{a['category_id'] - 1} " + " ".join(f"{v:.6f}" if isinstance(v, float) else str(v)
                                                                 for v in vals))
            (out / "labels" / split / (Path(im["file_name"]).stem + ".txt")).write_text(
                "\n".join(lines) + ("\n" if lines else ""), encoding="utf-8")
        done.append(split)
    # fliplr is turned off in training: a mirrored DataMatrix is not a valid symbol, so a
    # flipped image has no "symbol TL". flip_idx is still required by the format.
    yaml_lines = [f"path: {out.resolve().as_posix()}"] + [f"{s}: images/{s}" for s in done]
    yaml_lines += ["kpt_shape: [4, 3]", "flip_idx: [1, 0, 3, 2]", "names:"]
    yaml_lines += [f"  {i}: {n}" for i, n in enumerate(CLASSES)]
    (out / "data.yaml").write_text("\n".join(yaml_lines) + "\n", encoding="utf-8")
    return out


class PosePredictor:
    """V1: YOLO-pose. infer() = Ultralytics' own pipeline (letterbox, forward, NMS,
    keypoints scaled back to the original image)."""

    def __init__(self, name, weights_path, imgsz, device, score_floor, max_det):
        from ultralytics import YOLO
        self.name = name
        self.model = YOLO(str(weights_path))
        self.imgsz, self.device, self.score_floor, self.max_det = imgsz, device, score_floor, max_det

    def infer(self, img_bgr):
        return self.model.predict(img_bgr, imgsz=self.imgsz, conf=self.score_floor, max_det=self.max_det,
                                  device=self.device, verbose=False)[0]

    @staticmethod
    def unpack(r):
        if r.keypoints is None or len(r.boxes) == 0:
            return []
        k = r.keypoints.data.cpu().numpy()[..., :2]          # (N, 4, 2) pixel coords
        return list(zip(r.boxes.conf.tolist(), r.boxes.cls.int().tolist(), r.boxes.xyxy.cpu().numpy(), k))

    def predict(self, img_bgr):
        H, W = img_bgr.shape[:2]
        return [quad_record(sc, CLASSES[c], q, W, H) for sc, c, _, q in self.unpack(self.infer(img_bgr))]

    def n_params(self):
        return sum(p.numel() for p in self.model.model.parameters())


# ---------------------------------------------------------------- V2 stage 2: crop -> corners

def crop_square(gray, cx, cy, side, out_px):
    """Axis-aligned square of `side` px centred on (cx, cy) (edge coords), resized to
    out_px. Returns (patch, x0, y0, scale) with full = x0 + patch / scale."""
    x0, y0 = cx - side / 2, cy - side / 2
    s = out_px / side
    src, ox, oy, a = gray, 0.0, 0.0, s      # output edge coord v = a * (X - ox) - (x0 - ox) * s
    if s < 1:
        # anti-aliasing: cut an integer window (replicated border), INTER_AREA it down by
        # ~s, then place it with a sub-pixel affine warp
        xa, ya = int(np.floor(x0)) - 2, int(np.floor(y0)) - 2
        n = int(np.ceil(side)) + 5
        H, W = gray.shape[:2]
        win = cv2.copyMakeBorder(gray[max(0, ya):max(0, min(H, ya + n)), max(0, xa):max(0, min(W, xa + n))],
                                 max(0, -ya), max(0, ya + n - H), max(0, -xa), max(0, xa + n - W),
                                 cv2.BORDER_REPLICATE)
        m = max(1, int(round(n * s)))
        src = cv2.resize(win, (m, m), interpolation=cv2.INTER_AREA)
        ox, oy, a = xa, ya, s * n / m               # window px -> output px
    # edge coords: v = a * u + b, u = window pixel (edge) coord; OpenCV works on centres
    bx, by = -(x0 - ox) * s, -(y0 - oy) * s
    M = np.array([[a, 0, a * 0.5 - 0.5 + bx], [0, a, a * 0.5 - 0.5 + by]], np.float32)
    patch = cv2.warpAffine(src, M, (out_px, out_px), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    return patch, x0, y0, s


def build_corner_net(pretrained=True):
    """ResNet-18 trunk (to stride 16) + one upsampling step merged with stride-4
    features -> 4 heatmaps at 1/4 resolution -> soft-argmax (sub-pixel corners)."""
    import torch
    import torch.nn as nn
    import torchvision

    class CornerNet(nn.Module):
        def __init__(self):
            super().__init__()
            r = torchvision.models.resnet18(weights="IMAGENET1K_V1" if pretrained else None)
            self.stem = nn.Sequential(r.conv1, r.bn1, r.relu, r.maxpool)      # /4
            self.l1, self.l2, self.l3 = r.layer1, r.layer2, r.layer3           # /4, /8, /16
            self.up3 = nn.Sequential(nn.Conv2d(256, 128, 1), nn.BatchNorm2d(128), nn.ReLU(inplace=True))
            self.up2 = nn.Sequential(nn.Conv2d(128 + 128, 96, 3, padding=1), nn.BatchNorm2d(96), nn.ReLU(inplace=True))
            self.up1 = nn.Sequential(nn.Conv2d(96 + 64, 64, 3, padding=1), nn.BatchNorm2d(64), nn.ReLU(inplace=True),
                                     nn.Conv2d(64, 4, 1))
            self.log_temp = nn.Parameter(torch.zeros(()))

        def forward(self, x):
            import torch.nn.functional as F
            f1 = self.l1(self.stem(x))
            f2 = self.l2(f1)
            f3 = self.l3(f2)
            u = F.interpolate(self.up3(f3), size=f2.shape[-2:], mode="bilinear", align_corners=False)
            u = self.up2(torch.cat([u, f2], 1))
            u = F.interpolate(u, size=f1.shape[-2:], mode="bilinear", align_corners=False)
            hm = self.up1(torch.cat([u, f1], 1))                              # (B, 4, h, w)
            B, K, h, w = hm.shape
            p = (hm.flatten(2) * self.log_temp.exp()).softmax(-1).view(B, K, h, w)
            # cell centres in input-pixel edge coordinates: (i + 0.5) * stride
            sx, sy = x.shape[-1] / w, x.shape[-2] / h
            xs = (torch.arange(w, device=x.device, dtype=p.dtype) + 0.5) * sx
            ys = (torch.arange(h, device=x.device, dtype=p.dtype) + 0.5) * sy
            cx = (p.sum(2) * xs).sum(-1)
            cy = (p.sum(3) * ys).sum(-1)
            return torch.stack([cx, cy], -1)                                   # (B, 4, 2) input px

    return CornerNet()


def to_tensor(patches, device):
    import torch
    x = torch.from_numpy(np.stack(patches)).float().div(255).to(device)        # (B, h, w)
    x = (x - 0.45) / 0.225
    return x[:, None].expand(-1, 3, -1, -1).contiguous()


class TwoStagePredictor:
    """V2: V1 network for the boxes, CornerNet on full-resolution crops for the corners
    of the code class (slides keep the V1 corners)."""

    def __init__(self, name, stage1, net_path, crop_px, margin, device):
        import torch
        self.torch = torch
        self.name, self.stage1, self.device = name, stage1, device
        self.crop_px, self.margin = int(crop_px), float(margin)
        self.net = build_corner_net(pretrained=False)
        self.net.load_state_dict(torch.load(net_path, map_location="cpu"))
        self.net.to(device).eval()

    def refine(self, gray, boxes):
        crops, meta = [], []
        for x0, y0, x1, y1 in boxes:
            side = max(x1 - x0, y1 - y0) * (1 + 2 * self.margin)
            p, ox, oy, s = crop_square(gray, (x0 + x1) / 2, (y0 + y1) / 2, side, self.crop_px)
            crops.append(p)
            meta.append((ox, oy, s))
        if not crops:
            return []
        with self.torch.inference_mode():
            q = self.net(to_tensor(crops, self.device)).float().cpu().numpy()
        return [q[i] / s + (ox, oy) for i, (ox, oy, s) in enumerate(meta)]

    def infer(self, img_bgr):
        dets = self.stage1.unpack(self.stage1.infer(img_bgr))
        code = [d for d in dets if CLASSES[d[1]] == "code"]
        gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)
        quads = self.refine(gray, [d[2] for d in code])
        out = [(sc, c, q) for (sc, c, _, _), q in zip(code, quads)]
        out += [(sc, c, k) for sc, c, _, k in dets if CLASSES[c] != "code"]
        return out

    def predict(self, img_bgr):
        H, W = img_bgr.shape[:2]
        return [quad_record(sc, CLASSES[c], q, W, H) for sc, c, q in self.infer(img_bgr)]

    def n_params(self):
        return self.stage1.n_params() + sum(p.numel() for p in self.net.parameters())
