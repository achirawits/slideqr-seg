"""Shared test setup: one temporary database with a tiny generated workbook (test fixture only)."""
import datetime as dt
import io
import os
import tempfile

import openpyxl
import pytest

os.environ["ARCHIVE_DB"] = os.path.join(tempfile.mkdtemp(), "t.db")

from fastapi.testclient import TestClient  # noqa: E402

from app import auth, db, importer  # noqa: E402
from app.main import app  # noqa: E402


def block_book():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "บล็อกภายใน S67-"
    ws.append(["BOX", "S67-", "จำนวน", "บล็อก", "ยืมบล็อคไปข้างนอก", "จำนวน บล็อค", "Block หรือ Slide", "ว/ด/ป ที่ขอยืมบล็อคไปข้างนอก"])
    ws.append(["1 6/1/2567", 1, 2, "A1-A2"])
    ws.append([1, 2, 1, "A1", "รักษาต่อ", None, "Block", "17/3/2568"])
    ws.append([2, 3, 3, "A1-A3"])
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf


@pytest.fixture(scope="session")
def client():
    conn = db.connect(init=True)
    kind, data, _ = importer.read_workbook(block_book())
    importer.apply(conn, data)
    for name, role in (("staff", "archivist"), ("doc", "borrower"), ("doc2", "borrower")):
        conn.execute("INSERT INTO users(username, display_name, role, pw_hash) VALUES (?,?,?,?)",
                     (name, name.upper(), role, auth.hash_pw("correct horse battery")))
    conn.close()
    with TestClient(app) as c:
        yield c


def login(c, name):
    c.cookies.clear()
    r = c.post("/api/login", json={"username": name, "password": "correct horse battery"})
    assert r.status_code == 200, r.text
    return {"X-CSRF": r.json()["csrf"]}


