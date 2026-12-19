"""Run the app locally against data/dev.db (a copy with test accounts). Real use: see README."""
import os
import pathlib

import uvicorn

here = pathlib.Path(__file__).parent
os.environ.setdefault("ARCHIVE_DB", str(here / "data" / "dev.db"))
os.chdir(here)
uvicorn.run("app.main:app", host="127.0.0.1", port=8800, reload=False)
