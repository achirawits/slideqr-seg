"""Render a PDF to one PNG per page (visual QA). Usage: python render.py deck.pdf outdir"""
import sys
from pathlib import Path

import fitz  # pymupdf

pdf, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
for old in out.glob("slide-*.png"):
    old.unlink()
doc = fitz.open(pdf)
for i, page in enumerate(doc, 1):
    p = out / f"slide-{i:02d}.png"
    page.get_pixmap(dpi=110).save(p)
    print(p.resolve())
