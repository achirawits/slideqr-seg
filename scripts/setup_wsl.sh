#!/usr/bin/env bash
# One-time setup inside WSL2 Ubuntu 24.04 (run from the repo root inside the Linux
# file system, e.g. ~/slideqr-seg). The apt step needs your sudo password, so it is
# printed rather than run:
#   sudo apt update && sudo apt install -y python3-venv python3-pip libdmtx0b fonts-dejavu
set -euo pipefail

HINT="sudo apt install -y python3-venv python3-pip libdmtx0b fonts-dejavu"
for pkg in python3-venv fonts-dejavu; do
  dpkg -s "$pkg" >/dev/null 2>&1 || { echo "missing $pkg: $HINT"; exit 1; }
done
# Ubuntu 24.04 ships libdmtx as libdmtx0t64 (apt maps libdmtx0b to it): check the library itself
ldconfig -p | grep -q 'libdmtx\.so' || { echo "missing libdmtx: $HINT"; exit 1; }
case "$(pwd)" in /mnt/*) echo "run this from the Linux file system (e.g. ~/slideqr-seg), not /mnt/c"; exit 1;; esac

python3 -m venv .venv
. .venv/bin/activate
python -m pip install -q --upgrade pip
# Exact versions that reproduced docs/results_synthetic.md (includes torch cu128).
# The loose requirements*.txt files are only the top-level list for deliberate upgrades.
python -m pip install -q -r requirements-lock.txt

python - <<'EOF'
import torch
assert torch.cuda.is_available(), "CUDA not visible inside WSL"
print("torch", torch.__version__, "cuda", torch.version.cuda, torch.cuda.get_device_name(0),
      "sm_%d%d" % torch.cuda.get_device_capability(0), "archs", torch.cuda.get_arch_list())
x = torch.randn(1024, 1024, device="cuda")
print("matmul ok:", bool((x @ x).isfinite().all()))
EOF
echo "setup done"
