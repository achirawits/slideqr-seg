"""Password change, sign-out everywhere, health, photo reading, backup. Synthetic data only."""
import io
import os
import sqlite3
import tempfile
from pathlib import Path

import cv2
import numpy as np
import pytest
import zxingcpp

from app import auth, manage

from conftest import login

PW = "correct horse battery"


@pytest.fixture()
def fresh(client):
    """A borrower of its own, so password changes here do not disturb the other tests."""
    from app import db
    conn = db.connect()
    name = "pw" + os.urandom(3).hex()
    conn.execute("INSERT INTO users(username, display_name, role, pw_hash) VALUES (?,?, 'borrower', ?)",
                 (name, name, auth.hash_pw(PW)))
    conn.close()
    return name


def _login(c, name, pw=PW):
    c.cookies.clear()
    r = c.post("/api/login", json={"username": name, "password": pw})
    return r, ({"X-CSRF": r.json()["csrf"]} if r.status_code == 200 else None)


def test_change_password_needs_old_one_and_signs_out_other_devices(client, fresh):
    _, h_old = _login(client, fresh)
    other_cookie = client.cookies.get("sq_session")          # pretend this is the phone
    _, h = _login(client, fresh)
    assert client.post("/api/password", headers=h, json={"old": "wrong one!!", "new": "a brand new phrase"}).status_code == 400
    assert client.post("/api/password", headers=h, json={"old": PW, "new": PW}).status_code == 400
    assert client.post("/api/password", headers=h, json={"old": PW, "new": "short"}).status_code == 400
    r = client.post("/api/password", headers=h, json={"old": PW, "new": "a brand new phrase"})
    assert r.status_code == 200
    assert client.get("/api/me").status_code == 200         # this device keeps working
    client.cookies.clear()
    client.cookies.set("sq_session", other_cookie)
    assert client.get("/api/me").status_code == 401         # the other device is out
    assert _login(client, fresh)[0].status_code == 401
    assert _login(client, fresh, "a brand new phrase")[0].status_code == 200


def test_wrong_old_password_is_limited(client, fresh):
    _, h = _login(client, fresh)
    codes = [client.post("/api/password", headers=h, json={"old": f"guess {i} xx", "new": "a brand new phrase"}).status_code
             for i in range(6)]
    assert codes[:5] == [400] * 5 and codes[5] == 429


def test_logout_all_ends_every_session(client, fresh):
    _, h = _login(client, fresh)
    first = client.cookies.get("sq_session")
    _, h = _login(client, fresh)
    assert client.post("/api/logout-all", headers=h).status_code == 200
    for cookie in (first,):
        client.cookies.clear()
        client.cookies.set("sq_session", cookie)
        assert client.get("/api/me").status_code == 401


def test_setup_token_never_in_url(client):
    h = login(client, "staff")
    link = client.post("/api/users", headers=h, json={"username": "linkdoc", "display_name": "ลิงก์"}).json()["link"]
    token = link.split("#setup/")[1]
    client.cookies.clear()
    assert client.post("/api/setup/check", json={"token": token}).json()["username"] == "linkdoc"
    assert client.get(f"/api/setup/{token}").status_code in (404, 405)


def test_health_and_long_digit_search(client):
    assert client.get("/api/health").json() == {"ok": True}
    login(client, "staff")
    assert client.get("/api/search?q=8850999000017").json() == {"results": []}  # a shop barcode, not a case


def _label_photo(texts):
    """A white tray with one printed DataMatrix per text, as a JPEG."""
    tray = np.full((700, 300 + 260 * len(texts), 3), 235, np.uint8)
    for i, t in enumerate(texts):
        code = np.array(zxingcpp.write_barcode_to_image(zxingcpp.create_barcode(t, zxingcpp.BarcodeFormat.DataMatrix), scale=8))
        code = cv2.cvtColor(code, cv2.COLOR_GRAY2BGR) if code.ndim == 2 else code
        y, x = 250, 150 + 260 * i
        tray[y:y + code.shape[0], x:x + code.shape[1]] = code
    ok, jpg = cv2.imencode(".jpg", tray)
    return jpg.tobytes()


def test_read_photo_finds_every_label(client):
    h = login(client, "staff")
    # the hospital's label format: block letter, block number, case, code; two blocks of one case
    photo = _label_photo(["A,01,S67-00003,XX0001", "A,02,S67-00003,XX0001", "B,01,S67-00001,YY0002", "not a case"])
    r = client.post("/api/read", headers=h, files={"file": ("tray.jpg", photo, "image/jpeg")})
    assert r.status_code == 200, r.text
    out = r.json()
    assert [(c["case_no"], c["item"]) for c in out["codes"]] == [
        ("S67-00003", "A1"), ("S67-00003", "A2"), ("S67-00001", "B1"), (None, None)]  # one entry per label, left to right
    assert out["codes"][0]["case"]["state"] == "in"
    q = out["codes"][1]["quad"]
    assert len(q) == 4 and 400 < q[0][0] < 700  # positions are in photo coordinates, also when read from a tile


def test_read_photo_rejects_non_images_and_borrowers(client):
    h = login(client, "staff")
    assert client.post("/api/read", headers=h, files={"file": ("x.jpg", b"not an image", "image/jpeg")}).status_code == 400
    h = login(client, "doc")
    assert client.post("/api/read", headers=h, files={"file": ("x.jpg", _label_photo(["S67-00001"]), "image/jpeg")}).status_code == 403


def test_backup_is_a_working_copy_and_keeps_only_the_newest(client, monkeypatch):
    folder = Path(tempfile.mkdtemp())
    for i in range(3):
        (folder / f"archive-2000010{i}-000000.db").write_bytes(b"old")
    assert manage.backup(folder, keep=2) == 0
    left = sorted(folder.glob("archive-*.db"))
    assert len(left) == 2 and left[0].name == "archive-20000102-000000.db"
    copy = sqlite3.connect(left[-1])
    assert copy.execute("SELECT COUNT(*) FROM holdings").fetchone()[0] > 0
    copy.close()
