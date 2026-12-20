"""Login, sessions and one-time setup links.

- Passwords are stored only as scrypt hashes (a slow one-way function), so a copy
  of the database does not reveal them.
- No one ever types another person's password: the archivist creates an account
  and the system makes a one-time link; the owner opens it and picks a password.
- The browser holds a random session token in an HttpOnly cookie (scripts on the
  page cannot read it). The database keeps only its SHA-256, so a leaked database
  cannot be used to log in.
"""
from __future__ import annotations

import base64
import datetime as dt
import hashlib
import hmac
import secrets
import time
from collections import defaultdict, deque

N, R, P = 2**14, 8, 1
LOCK_AFTER, LOCK_MIN = 5, 15
SESSION_HOURS = {"archivist": 12, "borrower": 24 * 14}
SETUP_HOURS = 72


def _b64(b: bytes) -> str:
    return base64.b64encode(b).decode()


def hash_pw(pw: str) -> str:
    salt = secrets.token_bytes(16)
    h = hashlib.scrypt(pw.encode(), salt=salt, n=N, r=R, p=P, dklen=32)
    return f"scrypt${N}${R}${P}${_b64(salt)}${_b64(h)}"


def verify_pw(pw: str, stored: str | None) -> bool:
    if not stored:
        hashlib.scrypt(b"x", salt=b"0" * 16, n=N, r=R, p=P, dklen=32)  # same time as a real check
        return False
    _, n, r, p, salt, h = stored.split("$")
    got = hashlib.scrypt(pw.encode(), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p), dklen=32)
    return hmac.compare_digest(got, base64.b64decode(h))


def pw_problem(pw: str, username: str = "") -> str | None:
    if len(pw) < 10:
        return "รหัสผ่านต้องยาวอย่างน้อย 10 ตัวอักษร"
    if len(pw) > 200:
        return "รหัสผ่านยาวเกินไป"
    if username and username.lower() in pw.lower():
        return "รหัสผ่านต้องไม่มีชื่อผู้ใช้อยู่ข้างใน"
    if len(set(pw)) < 4:
        return "รหัสผ่านเดาง่ายเกินไป"
    return None


def _now():
    return dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)


def _iso(t: dt.datetime) -> str:
    return t.strftime("%Y-%m-%d %H:%M:%S")


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


# ---------------------------------------------------------------- sessions

def create_session(conn, user) -> tuple[str, str]:
    token, csrf = secrets.token_urlsafe(32), secrets.token_urlsafe(16)
    now = _now()
    exp = now + dt.timedelta(hours=SESSION_HOURS[user["role"]])
    conn.execute("DELETE FROM sessions WHERE expires_at < ?", (_iso(now),))
    conn.execute("INSERT INTO sessions VALUES (?,?,?,?,?)", (token_hash(token), user["id"], csrf, _iso(now), _iso(exp)))
    return token, csrf


def session_user(conn, token: str | None):
    if not token:
        return None, None
    row = conn.execute(
        """SELECT u.*, s.csrf, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1""",
        (token_hash(token), _iso(_now())),
    ).fetchone()
    if not row:
        return None, None
    return row, row["csrf"]


def end_session(conn, token: str | None):
    if token:
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash(token),))


# ---------------------------------------------------------------- login with lockout

# shortcut: counters live in this process, so a restart clears them; fine for one server, move to a table if several run
_ip_tries: dict[str, deque] = defaultdict(deque)
_name_fails: dict[tuple, deque] = defaultdict(deque)
IP_LIMIT, IP_WINDOW = 30, 600  # per address: 30 tries per 10 minutes


def _recent(q: deque, window: float) -> int:
    now = time.monotonic()
    while q and now - q[0] > window:
        q.popleft()
    return len(q)


def ip_blocked(ip: str) -> bool:
    blocked = _recent(_ip_tries[ip], IP_WINDOW) >= IP_LIMIT
    if not _ip_tries[ip]:
        del _ip_tries[ip]  # do not keep one entry per address forever
    return blocked


def _name_key(username: str, ip: str) -> tuple:
    # the lock covers this name from this address only: a stranger guessing cannot lock the archivist out of her own desk
    return (username.strip().lower(), ip)


def name_locked(username: str, ip: str) -> bool:
    key = _name_key(username, ip)
    locked = _recent(_name_fails[key], LOCK_MIN * 60) >= LOCK_AFTER
    if not _name_fails[key]:
        del _name_fails[key]  # do not keep one entry per guessed name forever
    return locked


def note_fail(username: str, ip: str):
    _name_fails[_name_key(username, ip)].append(time.monotonic())


def login(conn, username: str, pw: str, ip: str):
    """Returns (user, error message)."""
    if ip_blocked(ip):
        return None, "ลองหลายครั้งเกินไป รอ 10 นาทีแล้วลองใหม่"
    _ip_tries[ip].append(time.monotonic())
    user = conn.execute("SELECT * FROM users WHERE username = ?", (username.strip(),)).fetchone()
    if name_locked(username, ip):
        verify_pw(pw, None)
        return None, "ใส่รหัสผิดหลายครั้ง ลองใหม่ในอีก 15 นาที"
    ok = verify_pw(pw, user["pw_hash"] if user else None)
    if not ok or not user or not user["active"]:
        note_fail(username, ip)
        return None, "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"
    conn.execute("UPDATE users SET last_login = ? WHERE id = ?", (_iso(_now()), user["id"]))
    _name_fails.pop(_name_key(username, ip), None)
    _ip_tries.pop(ip, None)
    return user, None


# ---------------------------------------------------------------- one-time setup links

def new_setup_link(conn, user_id: int) -> str:
    token = secrets.token_urlsafe(24)
    conn.execute("DELETE FROM setup_links WHERE user_id = ?", (user_id,))
    conn.execute(
        "INSERT INTO setup_links VALUES (?,?,?)",
        (token_hash(token), user_id, _iso(_now() + dt.timedelta(hours=SETUP_HOURS))),
    )
    return token


def setup_link_user(conn, token: str):
    return conn.execute(
        """SELECT u.* FROM setup_links l JOIN users u ON u.id = l.user_id
           WHERE l.token_hash = ? AND l.expires_at > ? AND u.active = 1""",
        (token_hash(token), _iso(_now())),
    ).fetchone()


def end_all_sessions(conn, user_id: int):
    conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))


def set_password(conn, user_id: int, pw: str):
    """New password: drop every setup link and every open session of this person."""
    conn.execute("UPDATE users SET pw_hash = ?, failed = 0, locked_until = NULL WHERE id = ?", (hash_pw(pw), user_id))
    conn.execute("DELETE FROM setup_links WHERE user_id = ?", (user_id,))
    conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
