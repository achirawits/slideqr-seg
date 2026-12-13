"""Train the corner models (V1 single model, V2 stage 2).

  python scripts/train_corners.py --model v1_pose
  python scripts/train_corners.py --model v2_twostage          # needs v1_pose trained first

Both train until the validation metric stops improving (train.epochs / train.patience
in configs/train.yaml, per-model override allowed); training time is recorded but not
compared.
"""
import argparse
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from slideqr import corners as K  # noqa: E402
from slideqr.config import dump_config, load_config  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from train import env_info, seed_all, stop_rule  # noqa: E402
os.environ.setdefault("YOLO_CONFIG_DIR", str(ROOT / "runs" / "ultralytics_config"))


# ---------------------------------------------------------------- V1

def train_pose(name, cfg, out_dir):
    from ultralytics import YOLO
    mc, tc = cfg["models"][name], cfg["train"]
    pose_root = Path(cfg["data_root"]) / "pose"
    if not (pose_root / "data.yaml").exists():
        K.write_pose_dataset(cfg["data_root"], pose_root)
    epochs, patience, _ = stop_rule(name, cfg)  # Ultralytics has no min_delta
    model = YOLO(mc["weights"])
    model.train(data=str((pose_root / "data.yaml").resolve()), imgsz=tc["imgsz"], epochs=epochs,
                patience=patience, batch=mc["batch"], workers=tc["workers"], seed=cfg["seed"],
                deterministic=False, fliplr=0.0, project=str(out_dir.parent), name=out_dir.name, exist_ok=True,
                plots=False, verbose=True)
    best = out_dir / "weights" / "best.pt"
    if not best.exists():
        raise FileNotFoundError(best)
    return best


# ---------------------------------------------------------------- V2 stage 2

def build_cache(root, split, ctx):
    """One grayscale window per code (fully inside the image, not ignored), `ctx` x the
    code size, cut at FULL resolution. Returns list of (window, corners in window px)."""
    ann = json.loads((Path(root) / "annotations" / f"instances_{split}.json").read_text(encoding="utf-8"))
    by_img = {}
    for a in ann["annotations"]:
        if a["category_id"] == 1 and not a["iscrowd"]:
            by_img.setdefault(a["image_id"], []).append(a)
    ims = [im for im in ann["images"] if im["id"] in by_img]

    def one(im):
        gray = cv2.imread(str(Path(root) / "images" / split / im["file_name"]), cv2.IMREAD_GRAYSCALE)
        H, W = gray.shape
        out = []
        for a in by_img[im["id"]]:
            q = np.asarray(a["corners"], float).reshape(4, 2)
            if q.min() < 0 or q[:, 0].max() > W or q[:, 1].max() > H:
                continue
            c = (q.min(0) + q.max(0)) / 2
            n = int(np.ceil((q.max(0) - q.min(0)).max() * ctx))
            xa, ya = int(c[0]) - n // 2, int(c[1]) - n // 2
            win = cv2.copyMakeBorder(gray[max(0, ya):max(0, min(H, ya + n)), max(0, xa):max(0, min(W, xa + n))],
                                     max(0, -ya), max(0, ya + n - H), max(0, -xa), max(0, xa + n - W),
                                     cv2.BORDER_REPLICATE)
            out.append((win, q - (xa, ya)))
        return out

    with ThreadPoolExecutor(12) as ex:
        return [x for r in ex.map(one, ims) for x in r]


def sample(item, mc, rng, train):
    """Simulate a stage-1 box around the code (jittered), cut the crop like inference."""
    win, q = item
    if train:   # 90-degree turns and flips: the canonical order is recomputed afterwards
        k = int(rng.integers(4))
        for _ in range(k):
            h, w = win.shape
            win = np.ascontiguousarray(np.rot90(win, -1))      # clockwise
            q = np.stack([h - q[:, 1], q[:, 0]], 1)
        if rng.random() < 0.5:
            win = np.ascontiguousarray(win[:, ::-1])
            q = np.stack([win.shape[1] - q[:, 0], q[:, 1]], 1)
    x0, y0 = q.min(0)
    x1, y1 = q.max(0)
    sz = max(x1 - x0, y1 - y0)
    j = rng.normal(0, mc["box_jitter"], 4) * sz
    bx0, by0, bx1, by1 = x0 + j[0], y0 + j[1], x1 + j[2], y1 + j[3]
    side = max(bx1 - bx0, by1 - by0, 0.3 * sz) * (1 + 2 * mc["margin"]) * rng.uniform(0.9, 1.1)
    patch, ox, oy, s = K.crop_square(win, (bx0 + bx1) / 2, (by0 + by1) / 2, side, mc["crop_px"])
    if train:
        p = patch.astype(np.float32)
        p = (p - 128) * rng.uniform(0.7, 1.3) + 128 + rng.uniform(-25, 25)
        if rng.random() < 0.3:
            p = cv2.GaussianBlur(p, (0, 0), rng.uniform(0.3, 1.2))
        if rng.random() < 0.5:
            p += rng.normal(0, rng.uniform(1, 6), p.shape)
        patch = np.clip(p, 0, 255).astype(np.uint8)
    tgt = (K.canonical_quad(q) - (ox, oy)) * s
    return patch, tgt.astype(np.float32), s


def train_corner_net(name, cfg, out_dir):
    import torch
    mc, root = cfg["models"][name], cfg["data_root"]
    dev = torch.device("cuda")
    t0 = time.time()
    tr, va = build_cache(root, "train", mc["context"]), build_cache(root, "val", mc["context"])
    print(f"cache: {len(tr)} train / {len(va)} val codes, {time.time() - t0:.0f}s", flush=True)
    vrng = np.random.default_rng(1)
    val = [sample(it, mc, vrng, False) for it in va]                  # fixed jitter for validation
    vx = K.to_tensor([v[0] for v in val], dev)
    vt = torch.from_numpy(np.stack([v[1] for v in val])).to(dev)
    vs = torch.tensor([v[2] for v in val], device=dev)

    net = K.build_corner_net(pretrained=True).to(dev)
    opt = torch.optim.AdamW(net.parameters(), lr=mc["lr"], weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.ReduceLROnPlateau(opt, factor=0.5, patience=5)
    scaler = torch.amp.GradScaler("cuda")
    rng = np.random.default_rng(cfg["seed"])
    best, bad, log = 1e9, 0, []
    w_best = out_dir / "weights" / "best.pth"
    w_best.parent.mkdir(parents=True, exist_ok=True)
    B = int(mc["batch"])
    epochs, patience, _ = stop_rule(name, cfg)
    for ep in range(1, epochs + 1):
        net.train()
        order = rng.permutation(len(tr))
        tl = []
        for b in range(0, len(order) - B + 1, B):
            batch = [sample(tr[i], mc, rng, True) for i in order[b:b + B]]
            x = K.to_tensor([s[0] for s in batch], dev)
            t = torch.from_numpy(np.stack([s[1] for s in batch])).to(dev)
            with torch.autocast("cuda", dtype=torch.bfloat16):
                pred = net(x)
            loss = (pred.float() - t).abs().mean()
            opt.zero_grad(set_to_none=True)
            scaler.scale(loss).backward()
            scaler.step(opt)
            scaler.update()
            tl.append(loss.item())
        net.eval()
        errs = []
        with torch.inference_mode():
            for b in range(0, len(vx), 256):
                p = net(vx[b:b + 256]).float()
                errs.append(((p - vt[b:b + 256]).norm(dim=-1).mean(-1) / vs[b:b + 256]))
        err = torch.cat(errs)
        val_px = float(err.mean())
        sched.step(val_px)
        log.append(dict(epoch=ep, train_l1_crop_px=float(np.mean(tl)), val_corner_err_full_px_mean=val_px,
                        val_corner_err_full_px_median=float(err.median()), lr=opt.param_groups[0]["lr"],
                        seconds=time.time() - t0))
        print(log[-1], flush=True)
        if val_px < best - 1e-4:
            best, bad = val_px, 0
            torch.save(net.state_dict(), w_best)
        else:
            bad += 1
            if bad >= patience:
                print(f"early stop at epoch {ep}: no val improvement for {bad} epochs", flush=True)
                break
    (out_dir / "train_log.json").write_text(json.dumps(log, indent=1), encoding="utf-8")
    return w_best


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--config", default=str(ROOT / "configs" / "train.yaml"))
    ap.add_argument("--set", nargs="*", default=[])
    ap.add_argument("--out", default=None)
    args = ap.parse_args()
    cfg = load_config(args.config, args.set)
    fam = cfg["models"][args.model]["family"]
    out_dir = Path(args.out or ROOT / "runs" / "train" / args.model).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    dump_config(cfg, out_dir / "train_config.yaml")
    seed_all(cfg["seed"])
    t0 = time.time()
    if fam == "pose":
        weights = train_pose(args.model, cfg, out_dir)
    elif fam == "twostage":
        weights = train_corner_net(args.model, cfg, out_dir)
    else:
        raise SystemExit(f"{args.model} is family {fam}: use scripts/train.py")
    summary = dict(model=args.model, weights=str(weights), wall_clock_min=(time.time() - t0) / 60, env=env_info())
    (out_dir / "train_summary.json").write_text(json.dumps(summary, indent=1), encoding="utf-8")
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main()
