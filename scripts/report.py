"""Combine runs/eval/*/metrics.json into one Markdown report.

  python scripts/report.py --out docs/results_synthetic.md
"""
import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from slideqr.evaluation import METHODS  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
ORDER = ["maskrcnn", "yolo11n", "yolo26n", "rfdetr", "rfdetr_long", "oracle"]  # oracle = ground-truth corners
DISPLAY = {"rfdetr_long": "rfdetr_long (old run, before early stopping became the rule)"}
LABEL = {"full_image": "full image", "bbox_crop": "axis-aligned crop", "quad_warp": "4-corner warp",
         "warp_then_crop": "warp, then crop if no read"}


def pct(x):
    return "-" if x != x else f"{100 * x:.1f}%"


def num(x, f="{:.2f}"):
    return "-" if x is None or x != x else f.format(x)


def lat(d):
    if not d:
        return "-"
    return f"{d['model_mean_s'] * 1000:.0f} / {d['pipeline_mean_s'] * 1000:.0f}"


def e2e(d):
    return "-" if not d or "e2e_mean_s" not in d else f"{d['e2e_mean_s'] * 1000:.0f}"


def train_info(name):
    """Training length, reported for information only (not compared)."""
    p = ROOT / "runs" / "train" / name / "train_summary.json"
    if not p.exists():
        return "-"
    s = json.loads(p.read_text(encoding="utf-8"))
    return f"{s['wall_clock_min']:.0f} min" + (f" (cap {s['epoch_cap']} ep)" if "epoch_cap" in s else "")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="docs/results_synthetic.md")
    args = ap.parse_args()
    runs = {}
    for name in ORDER:
        p = ROOT / "runs" / "eval" / name / "metrics.json"
        if p.exists():
            runs[name] = json.loads(p.read_text(encoding="utf-8"))
    if not runs:
        raise SystemExit("no metrics found under runs/eval")
    L = ["# Model comparison - SYNTHETIC test images only", "",
         "All numbers come from synthetic renders; they are not real-photo results.", "",
         "* Same split, input long side 1280 (RF-DETR 1272), seed 0.",
         "* Every model trains until the validation metric stops improving (early stopping, see "
         "configs/train.yaml). Training time is listed for information only and is NOT compared.",
         "* Models are compared on accuracy and **inference time** (the time to use the model).",
         "* warp, then crop = 4-corner warp first, axis-aligned crop only when the warp gives no read.",
         "* Decoder for all three inputs: zxing-cpp, LocalAverage binarizer with GlobalHistogram fallback.",
         "* **oracle** = ground-truth corners pushed through the same scoring: the ceiling for each ppm bin "
         "(and, in the corner-error column, the floor of the mask -> quad conversion).", ""]

    L += ["## Summary", "",
          "| model | GPU ms/img end-to-end | CPU ms/img end-to-end | GPU ms/img model / pipeline | "
          "CPU ms/img model / pipeline | rig AP50 | rig AP50:95 | handheld AP50 | handheld AP50:95 | "
          "rig corner err (px, median) | params (M) | license | training (info only) |",
          "|" + "---|" * 13]
    for n, m in runs.items():
        if n == "oracle":
            continue
        s = m["splits"]
        rig, hh = s.get("test", {}), s.get("test_handheld", {})
        ce = next((r["corner_err_px_median"] for r in rig.get("per_bin", []) if r["bin"] == "all"), None)
        L.append("| " + " | ".join([
            DISPLAY.get(n, n), e2e(m.get("latency_gpu")), e2e(m.get("latency_cpu")),
            lat(m.get("latency_gpu")), lat(m.get("latency_cpu")),
            num(rig.get("mask_ap_code", {}).get("AP50"), "{:.3f}"), num(rig.get("mask_ap_code", {}).get("AP50_95"), "{:.3f}"),
            num(hh.get("mask_ap_code", {}).get("AP50"), "{:.3f}"), num(hh.get("mask_ap_code", {}).get("AP50_95"), "{:.3f}"),
            num(ce), num(m["params"] / 1e6, "{:.1f}"), m["license"], train_info(n)]) + " |")
    L += ["", "Latency, one image at a time: *end-to-end* = photo in, decoded IDs out (segmentation, then "
          "4-corner warp with crop fallback and zxing-cpp), what the application waits for; *model* = "
          "pre-processing + forward pass + the model's own post-processing at network resolution (comparable "
          "across models); *pipeline* = also full-resolution masks, RLE and contours. \"-\" = not measured yet "
          "(re-run `scripts/evaluate.py --timing-only`).", ""]

    for split, mode in [("test", "rig"), ("test_handheld", "handheld")]:
        L += [f"## Camera-decision ppm bins - {mode}", "",
              "Read rate = share of codes decoded correctly; wrong = decoded text that is not the code's payload.", "",
              "| model | bin | codes | detected | corner err median px | " +
              " | ".join(f"{LABEL[k]} read / wrong" for k in METHODS) + " |", "|" + "---|" * (5 + len(METHODS))]
        for n, m in runs.items():
            for r in m["splits"].get(split, {}).get("per_bin", []):
                if r["bin"] == "all" or r["bin"].startswith("["):
                    continue  # named camera-decision bins only
                L.append("| " + " | ".join([DISPLAY.get(n, n), r["bin"], str(r["n_codes"]), pct(r["detected"]),
                                            num(r["corner_err_px_median"])] +
                                           [f"{pct(r[f'{k}_read_rate'])} / {r[f'{k}_wrong_reads']}" for k in METHODS]) + " |")
        L.append("")

    for split, mode in [("test", "rig"), ("test_handheld", "handheld")]:
        L += [f"## All ppm bins - {mode}", ""]
        for n, m in runs.items():
            rows = m["splits"].get(split, {}).get("per_bin", [])
            if not rows:
                continue
            L += [f"### {DISPLAY.get(n, n)}", "", "| bin | codes | detected | corner err mean / median px | " +
                  " | ".join(f"{LABEL[k]} read / wrong" for k in METHODS) + " |", "|" + "---|" * (4 + len(METHODS))]
            for r in rows:
                L.append("| " + " | ".join([r["bin"], str(r["n_codes"]), pct(r["detected"]),
                                            f"{num(r['corner_err_px_mean'])} / {num(r['corner_err_px_median'])}"] +
                                           [f"{pct(r[f'{k}_read_rate'])} / {r[f'{k}_wrong_reads']}" for k in METHODS]) + " |")
            L.append("")
    audit = ROOT / "runs" / "wrong_reads" / "wrong_reads.json"
    if audit.exists():
        cases = json.loads(audit.read_text(encoding="utf-8"))
        L += ["## Wrong-read audit", "",
              f"`scripts/audit_wrong_reads.py`: **{len(cases)} wrong read(s)** over all models, both test sets "
              "and every decoder input. A read is judged against the code physically under the prediction; "
              "see `docs/wrong_read_audit.md` for the rule and the one case found in the first report.", ""]
        if cases:
            L += ["| split | image | model | method | truth | read | kind |", "|---|---|---|---|---|---|---|"]
            L += [f"| {c['split']} | {c['image']} | {c['model']} | {c['method']} | {c['truth']} | {c['read']} | {c['kind']} |"
                  for c in cases]
            L.append("")
    out = ROOT / args.out
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("\n".join(L) + "\n", encoding="utf-8")
    print(out)


if __name__ == "__main__":
    main()
