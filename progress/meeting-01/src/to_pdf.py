"""Print script.html to PDF with headless Chromium (handles Thai shaping), then render page PNGs for QA.

Usage: python to_pdf.py
"""
from pathlib import Path

import pymupdf
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parent
OUT = ROOT / "G##_SlideQR_บทพูด_Progress1.pdf"

with sync_playwright() as p:
    b = p.chromium.launch()
    page = b.new_page()
    page.goto((ROOT / "script.html").resolve().as_uri(), wait_until="networkidle")
    page.pdf(path=str(OUT), format="A4", print_background=True, prefer_css_page_size=True)
    b.close()

qa = ROOT / "qa"
qa.mkdir(exist_ok=True)
for old in qa.glob("page-*.png"):
    old.unlink()
doc = pymupdf.open(OUT)
for i, pg in enumerate(doc, 1):
    pg.get_pixmap(dpi=90).save(qa / f"page-{i}.png")
print(OUT, doc.page_count, "pages", sorted({f[3].split("+")[-1] for pg in doc for f in pg.get_fonts()}))
