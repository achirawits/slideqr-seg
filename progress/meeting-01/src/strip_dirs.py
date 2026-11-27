"""Rewrite a .pptx without directory entries (cloud importers such as Canva can reject them).

Usage: python strip_dirs.py deck.pptx
"""
import shutil
import sys
import zipfile
from pathlib import Path

src = Path(sys.argv[1])
tmp = src.with_suffix(".tmp")
with zipfile.ZipFile(src) as zin, zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zout:
    # [Content_Types].xml first, as Office writes it
    names = sorted((i for i in zin.infolist() if not i.filename.endswith("/")),
                   key=lambda i: i.filename != "[Content_Types].xml")
    for info in names:
        zout.writestr(info, zin.read(info.filename))
shutil.move(tmp, src)
print("stripped", src)
