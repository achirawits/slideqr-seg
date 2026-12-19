"""End-to-end through the HTTP API. Uses a tiny workbook built here (test fixture only),
never the real archive files."""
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


@pytest.fixture(scope="module")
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


def test_needs_login(client):
    client.cookies.clear()
    assert client.get("/api/search?q=S67-1").status_code == 401


def test_csrf_required_for_writes(client):
    login(client, "doc")
    r = client.post("/api/requests", json={"cases": "S67-1", "material": "All", "deliver_to": "ชั้น 3", "purpose": "Review"})
    assert r.status_code == 403


def test_borrower_cannot_use_staff_pages(client):
    h = login(client, "doc")
    assert client.get("/api/queue").status_code == 403
    assert client.post("/api/users", headers=h, json={"username": "x1x", "display_name": "x"}).status_code == 403


def test_lockout_after_wrong_passwords(client):
    client.cookies.clear()
    for _ in range(auth.LOCK_AFTER):
        client.post("/api/login", json={"username": "doc2", "password": "wrong password!"})
    r = client.post("/api/login", json={"username": "doc2", "password": "correct horse battery"})
    assert r.status_code == 401 and "15 นาที" in r.json()["detail"]


def test_request_pick_send_return_flow(client):
    h = login(client, "doc")
    chk = client.get("/api/check?cases=S67-1 S67-2 S67-99").json()["cases"]
    assert [c["state"] for c in chk] == ["in", "check", "absent"]  # S67-2 has an old loan with no return entry
    assert "borrower" not in chk[1]["loans"][0]  # doctors never see who else borrowed
    rid = client.post("/api/requests", headers=h, json={
        "cases": "s67-1, 67-3", "material": "All", "deliver_to": "ชั้น 3", "purpose": "Review"}).json()["id"]

    h = login(client, "staff")
    q = client.get("/api/queue").json()
    assert [(s["collection"], s["box"]) for s in q["route"]] == [("S67 ภายใน", 1), ("S67 ภายใน", 2)]
    r = client.post(f"/api/requests/{rid}/status", headers=h, json={"status": "sent"})
    assert r.json()["status"] == "sent"
    assert client.get("/api/case/S67-1").json()["state"] == "out"

    back = client.post("/api/return", headers=h, json={"case_no": "S67-00001"}).json()
    assert back["closed"] == 1 and back["case"]["holdings"][0]["box"] == 1
    client.post("/api/return", headers=h, json={"case_no": "S67-3"})

    h = login(client, "doc")
    mine = client.get("/api/requests/mine").json()
    assert mine["requests"][0]["status"] == "returned"


def test_reimport_keeps_web_rows(client):
    h = login(client, "staff")
    client.post("/api/holdings", headers=h, json={"case_no": "S67-50", "collection": "S67 ภายใน", "box": 2, "blocks_raw": "a1-a2"})
    r = client.post("/api/import/preview", headers=h, files={"file": ("b.xlsx", block_book(), "application/octet-stream")})
    assert r.json()["diff"]["holdings"] == {"added": 0, "changed": 0, "unchanged": 3, "removed": 0}
    client.post("/api/import/apply", headers=h, json={"token": r.json()["token"]})
    assert client.get("/api/case/S67-50").json()["holdings"][0]["blocks"] == ["A1", "A2"]
    assert client.get("/api/case/S67-1").json()["state"] == "in"


def test_setup_link_sets_password_once(client):
    h = login(client, "staff")
    link = client.post("/api/users", headers=h, json={"username": "newdoc", "display_name": "พ.ใหม่"}).json()["link"]
    token = link.split("#setup/")[1]
    client.cookies.clear()
    assert client.post("/api/setup", json={"token": token, "password": "short"}).status_code == 400
    assert client.post("/api/setup", json={"token": token, "password": "a much longer secret"}).status_code == 200
    assert client.post("/api/setup", json={"token": token, "password": "a much longer secret"}).status_code == 404
    assert client.post("/api/login", json={"username": "newdoc", "password": "a much longer secret"}).status_code == 200


def test_return_scan_settles_old_excel_loan_and_survives_reimport(client):
    h = login(client, "staff")
    assert client.get("/api/case/S67-2").json()["state"] == "check"  # Excel: lent out, no return entry
    back = client.post("/api/return", headers=h, json={"case_no": "S67-2"}).json()
    assert back["closed"] == 1 and back["case"]["state"] == "in"
    r = client.post("/api/import/preview", headers=h, files={"file": ("b.xlsx", block_book(), "application/octet-stream")})
    client.post("/api/import/apply", headers=h, json={"token": r.json()["token"]})
    assert client.get("/api/case/S67-2").json()["state"] == "in"  # the archivist's check was not wiped by Excel
