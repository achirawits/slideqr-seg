#!/usr/bin/env bash
# Meeting-1 reproducibility rerun: regenerate synth_v1 from the same seed, then train and
# evaluate YOLO11n and Mask R-CNN with the shared conditions in configs/train.yaml.
# Copied into ~/slideqr-seg and run there (Linux file system). Log: runs/rerun.log
set -uo pipefail
cd ~/slideqr-seg
mkdir -p runs
log() { echo "[$(date +%F' '%T)] $*"; }
log "pip freeze (key packages)"
.venv/bin/pip freeze | grep -iE '^(torch|torchvision|ultralytics|numpy|opencv-python|pillow|segno|pylibdmtx|zxing-cpp|pycocotools)='
log "generate synth_v1"
.venv/bin/python scripts/generate.py --out data/synth_v1 --n-rig 3000 --n-handheld 600 --workers 8 > runs/generate.log 2>&1 \
  || { log "GENERATE FAILED (runs/generate.log)"; tail -20 runs/generate.log; exit 1; }
tail -5 runs/generate.log
log "train + evaluate: yolo11n maskrcnn"
bash scripts/run_all.sh yolo11n maskrcnn
log "RERUN DONE"
