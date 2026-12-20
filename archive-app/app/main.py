"""SlideQR Archive web app: one FastAPI process, one SQLite file, one static page."""
from __future__ import annotations

import contextlib
import datetime as dt
import json
import os
import secrets
import tempfile
import threading
import time
from collections import OrderedDict
from pathlib import Path

from fastapi import Depends, FastAPI, File, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import auth, db, importer, reader
from .ids import expand_blocks, parse_cases

STATIC = Path(__file__).parent / "static"
COOKIE = "sq_session"
MAX_UPLOAD = 40 * 1024 * 1024
MAX_PHOTO = 20 * 1024 * 1024
DEFAULT_LOAN_DAYS = 14

@contextlib.asynccontextmanager
async def lifespan(_app):
    db.connect(init=True).close()
    if os.environ.get("ARCHIVE_MODEL"):  # load the corner model now (~10 s), not on the archivist's first photo
        threading.Thread(target=reader.status, daemon=True).start()
    yield


app = FastAPI(title="SlideQR Archive", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    resp = await call_next(request)
    resp.headers["Content-Security-Policy"] = (
        "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; "
        "font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    )
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["Referrer-Policy"] = "no-referrer"
    resp.headers["X-Frame-Options"] = "DENY"
    resp.headers["Permissions-Policy"] = "camera=(self), microphone=(), geolocation=()"
    if request.url.scheme == "https":  # behind Cloudflare: browsers must never fall back to plain http
        resp.headers["Strict-Transport-Security"] = "max-age=31536000"
    if request.url.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    else:  # page and scripts: always ask the server (a cheap 304 when unchanged), so an update reaches everyone at once
        resp.headers["Cache-Control"] = "no-cache"
    return resp


# ---------------------------------------------------------------- plumbing

def conn_dep():
    c = db.connect()
    try:
        yield c
    finally:
        c.close()


class Ctx:
    def __init__(self, conn, user):
        self.conn, self.user = conn, user

    @property
    def archivist(self):
        return self.user["role"] == "archivist"


def _client_ip(request: Request) -> str:
    # Behind Cloudflare Tunnel every request arrives from 127.0.0.1. `manage serve` starts uvicorn with
    # proxy headers trusted from 127.0.0.1 only, so this is the visitor's real address, not cloudflared's.
    return request.client.host if request.client else "?"


def current(request: Request, conn=Depends(conn_dep)) -> Ctx:
    user, csrf = auth.session_user(conn, request.cookies.get(COOKIE))
    if not user:
        raise HTTPException(401, "กรุณาเข้าสู่ระบบ")
    if request.method not in ("GET", "HEAD") and not secrets.compare_digest(request.headers.get("X-CSRF", ""), csrf):
        raise HTTPException(403, "หน้าเว็บหมดอายุ กรุณาโหลดใหม่")
    return Ctx(conn, user)


def staff(ctx: Ctx = Depends(current)) -> Ctx:
    if not ctx.archivist:
        raise HTTPException(403, "เฉพาะเจ้าหน้าที่ห้องคลัง")
    return ctx


TH = dt.timezone(dt.timedelta(hours=7))  # Thailand has no daylight saving: a fixed offset is exact


def today() -> str:
    """Thai date, whatever clock the server runs on (cloud servers usually run UTC)."""
    return dt.datetime.now(TH).date().isoformat()


def now_th() -> str:
    return dt.datetime.now(TH).strftime("%Y-%m-%d %H:%M:%S")


def rows(cur):
    return [dict(r) for r in cur.fetchall()]


# ---------------------------------------------------------------- case lookups

COLL_ORDER = "CAST(substr(collection, 2, 2) AS INTEGER), collection"


def case_info(conn, case_no: str, full: bool) -> dict:
    """Where a case is and whether it is in. full=False hides who borrowed it."""
    holds = rows(conn.execute(
        f"SELECT id, collection, box, intake_date, block_count, blocks_raw, blocks, outside_ref, origin, src_ref "
        f"FROM holdings WHERE case_no = ? ORDER BY {COLL_ORDER}, box", (case_no,)))
    for h in holds:
        h["blocks"] = json.loads(h["blocks"]) if h["blocks"] else None
    loans = rows(conn.execute(
        "SELECT * FROM loans WHERE case_no = ? ORDER BY COALESCE(out_date, '') DESC, id DESC", (case_no,)))
    open_ = [l for l in loans if l["status"] == "out"]
    unknown = [l for l in loans if l["status"] == "unknown"]
    if open_:
        state = "out"
    elif not holds:
        state = "absent"
    elif unknown:
        state = "check"
    else:
        state = "in"
    for l in open_:
        l["overdue"] = bool(l["due_date"] and l["due_date"] < today())
    if not full:
        keep = ("items", "material", "out_date", "due_date", "status", "overdue")
        loans = [{k: l.get(k) for k in keep} for l in open_ + unknown]
        holds = [{k: h[k] for k in ("collection", "box", "blocks_raw", "blocks", "block_count")} for h in holds]
    out = {"case_no": case_no, "state": state, "holdings": holds, "loans": loans}
    if full:
        out["requests"] = rows(conn.execute(
            "SELECT id, submitted_at, requester, material, deliver_to, purpose, status, origin FROM requests "
            "WHERE cases LIKE ? ORDER BY submitted_at DESC", (f'%"{case_no}"%',)))
    return out


@app.get("/api/search")
def search(q: str, ctx: Ctx = Depends(current)):
    q = q.strip()[:60]
    if not q:
        return {"results": []}
    found = parse_cases(q, default_prefix="S")
    if found:
        hits = found
    else:
        digits = "".join(ch for ch in q if ch.isdigit())
        if not 3 <= len(digits) <= 9:  # a scanned shop barcode (13 digits) is no case number and would overflow SQLite
            return {"results": []}
        hits = [r[0] for r in ctx.conn.execute(
            "SELECT DISTINCT case_no FROM holdings WHERE CAST(substr(case_no, instr(case_no, '-') + 1) AS INTEGER) = ? "
            "OR outside_ref LIKE ? ORDER BY case_no DESC LIMIT 30", (int(digits), f"%{digits}%"))]
    return {"results": [case_info(ctx.conn, c, ctx.archivist) for c in hits[:30]]}


@app.get("/api/check")
def check(cases: str, ctx: Ctx = Depends(current)):
    """Live check while a doctor types case numbers into the request form."""
    found = parse_cases(cases[:2000], default_prefix="S")[:40]
    return {"cases": [case_info(ctx.conn, c, False) for c in found]}


@app.get("/api/case/{case_no}")
def case_detail(case_no: str, ctx: Ctx = Depends(current)):
    found = parse_cases(case_no, default_prefix="S")
    if not found:
        raise HTTPException(400, "เลขเคสไม่ถูกต้อง")
    return case_info(ctx.conn, found[0], ctx.archivist)


# ---------------------------------------------------------------- auth endpoints

class LoginIn(BaseModel):
    username: str = Field(max_length=80)
    password: str = Field(max_length=200)


def _set_cookie(request: Request, resp: Response, token: str, hours: int):
    secure = request.url.scheme == "https" or os.environ.get("ARCHIVE_SECURE_COOKIE") == "1"
    resp.set_cookie(COOKIE, token, max_age=hours * 3600, httponly=True, samesite="strict", secure=secure, path="/")


def _me(user, csrf):
    return {"id": user["id"], "username": user["username"], "name": user["display_name"], "role": user["role"], "csrf": csrf}


@app.post("/api/login")
def do_login(body: LoginIn, request: Request, conn=Depends(conn_dep)):
    user, err = auth.login(conn, body.username, body.password, _client_ip(request))
    db.audit(conn, user["id"] if user else None, "login" if user else "login_failed", body.username[:80])
    if not user:
        raise HTTPException(401, err)
    token, csrf = auth.create_session(conn, user)
    resp = JSONResponse(_me(user, csrf))
    _set_cookie(request, resp, token, auth.SESSION_HOURS[user["role"]])
    return resp


@app.post("/api/logout")
def do_logout(request: Request, conn=Depends(conn_dep)):
    auth.end_session(conn, request.cookies.get(COOKIE))
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(COOKIE, path="/")
    return resp


@app.get("/api/me")
def me(ctx: Ctx = Depends(current)):
    return _me(ctx.user, ctx.user["csrf"])


class TokenIn(BaseModel):
    token: str = Field(max_length=100)


@app.post("/api/setup/check")
def setup_info(body: TokenIn, conn=Depends(conn_dep)):
    """POST, not GET: a token in the URL path would be written to server and Cloudflare logs."""
    u = auth.setup_link_user(conn, body.token)
    if not u:
        raise HTTPException(404, "ลิงก์นี้ใช้ไม่ได้แล้ว ขอลิงก์ใหม่จากเจ้าหน้าที่ห้องคลัง")
    return {"name": u["display_name"], "username": u["username"]}


class SetupIn(BaseModel):
    token: str = Field(max_length=100)
    password: str = Field(max_length=200)


@app.post("/api/setup")
def setup_password(body: SetupIn, conn=Depends(conn_dep)):
    u = auth.setup_link_user(conn, body.token)
    if not u:
        raise HTTPException(404, "ลิงก์นี้ใช้ไม่ได้แล้ว ขอลิงก์ใหม่จากเจ้าหน้าที่ห้องคลัง")
    problem = auth.pw_problem(body.password, u["username"])
    if problem:
        raise HTTPException(400, problem)
    auth.set_password(conn, u["id"], body.password)
    db.audit(conn, u["id"], "password_set", "via setup link")
    return {"ok": True, "username": u["username"]}


class PwIn(BaseModel):
    old: str = Field(max_length=200)
    new: str = Field(max_length=200)


@app.post("/api/password")
def change_password(body: PwIn, request: Request, ctx: Ctx = Depends(current)):
    """Needs the current password, so a phone left logged in cannot be used to take the account over."""
    ip = _client_ip(request)
    if auth.name_locked(ctx.user["username"], ip):
        raise HTTPException(429, "ใส่รหัสผ่านเดิมผิดหลายครั้ง ลองใหม่ในอีก 15 นาที")
    if not auth.verify_pw(body.old, ctx.user["pw_hash"]):
        auth.note_fail(ctx.user["username"], ip)
        raise HTTPException(400, "รหัสผ่านเดิมไม่ถูกต้อง")
    if body.new == body.old:
        raise HTTPException(400, "รหัสผ่านใหม่ต้องไม่ซ้ำรหัสเดิม")
    problem = auth.pw_problem(body.new, ctx.user["username"])
    if problem:
        raise HTTPException(400, problem)
    auth.set_password(ctx.conn, ctx.user["id"], body.new)  # also signs out every other device
    db.audit(ctx.conn, ctx.user["id"], "password_changed")
    token, csrf = auth.create_session(ctx.conn, ctx.user)
    resp = JSONResponse(_me(ctx.user, csrf))
    _set_cookie(request, resp, token, auth.SESSION_HOURS[ctx.user["role"]])
    return resp


@app.post("/api/logout-all")
def logout_all(ctx: Ctx = Depends(current)):
    """Lost phone or shared computer: end every session of this account, this one included."""
    auth.end_all_sessions(ctx.conn, ctx.user["id"])
    db.audit(ctx.conn, ctx.user["id"], "logout_all")
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(COOKIE, path="/")
    return resp


@app.get("/api/health")
def health(conn=Depends(conn_dep)):
    """For uptime checks: says the app and the database answer. No data, no login."""
    conn.execute("SELECT 1").fetchone()
    return {"ok": True}


# ---------------------------------------------------------------- reading labels from a photo

@app.post("/api/read")
def read_photo(file: UploadFile = File(...), ctx: Ctx = Depends(staff)):
    """One photo of 1-10 slides or blocks -> every case number on it, with where it is in the photo.
    The photo stays in memory only: it can show patient numbers, so it is never saved."""
    data = file.file.read(MAX_PHOTO + 1)
    if len(data) > MAX_PHOTO:
        raise HTTPException(413, "รูปใหญ่เกิน 20 MB")
    img = reader.decode_image(data)
    if img is None:
        raise HTTPException(400, "เปิดรูปนี้ไม่ได้ ใช้ไฟล์ JPG หรือ PNG")
    out = reader.read(img)
    for c in out["codes"]:
        c["case"] = case_info(ctx.conn, c["case_no"], True) if c["case_no"] else None
    db.audit(ctx.conn, ctx.user["id"], "photo_read", f"{len(out['codes'])} อ่านได้, {len(out['unread'])} อ่านไม่ได้")
    return out


# ---------------------------------------------------------------- requests (doctors)

class RequestIn(BaseModel):
    cases: str = Field(min_length=3, max_length=2000)
    material: str = Field(max_length=80)
    deliver_to: str = Field(max_length=200)
    purpose: str = Field(max_length=200)
    note: str = Field("", max_length=500)


@app.post("/api/requests")
def new_request(body: RequestIn, ctx: Ctx = Depends(current)):
    cases = parse_cases(body.cases, default_prefix="S")
    if not cases:
        raise HTTPException(400, "ไม่พบเลข Surgical ในช่องนี้ ตัวอย่างที่ถูก: S67-05678")
    if len(cases) > 30:
        raise HTTPException(400, "ขอได้ครั้งละไม่เกิน 30 เคส")
    cur = ctx.conn.execute(
        "INSERT INTO requests(submitted_at, requester, user_id, cases, cases_raw, material, deliver_to, purpose, note, status, origin) "
        "VALUES (?,?,?,?,?,?,?,?,?, 'new', 'web')",
        (now_th(), ctx.user["display_name"], ctx.user["id"], json.dumps(cases), body.cases.strip(), body.material.strip(),
         body.deliver_to.strip(), body.purpose.strip(), body.note.strip() or None))
    db.audit(ctx.conn, ctx.user["id"], "request_new", f"#{cur.lastrowid} {' '.join(cases)}")
    return {"id": cur.lastrowid, "cases": cases}


def _my_names(user):
    return [user["display_name"], *json.loads(user["aliases"] or "[]")]


@app.get("/api/requests/mine")
def my_requests(ctx: Ctx = Depends(current)):
    names = _my_names(ctx.user)
    marks = ",".join("?" * len(names))
    reqs = rows(ctx.conn.execute(
        f"SELECT * FROM requests WHERE user_id = ? OR (origin = 'excel' AND requester IN ({marks})) "
        f"ORDER BY submitted_at DESC LIMIT 300", (ctx.user["id"], *names)))
    loans = rows(ctx.conn.execute(
        "SELECT id, case_no, items, material, destination, out_date, due_date, returned_date, status, request_id "
        "FROM loans WHERE user_id = ? ORDER BY COALESCE(out_date,'') DESC LIMIT 300", (ctx.user["id"],)))
    for l in loans:
        l["overdue"] = l["status"] == "out" and bool(l["due_date"]) and l["due_date"] < today()
    for r in reqs:
        r["cases"] = json.loads(r["cases"])
    return {"requests": reqs, "loans": loans}


@app.post("/api/requests/{rid}/cancel")
def cancel_request(rid: int, ctx: Ctx = Depends(current)):
    r = ctx.conn.execute("SELECT * FROM requests WHERE id = ?", (rid,)).fetchone()
    if not r or (r["user_id"] != ctx.user["id"] and not ctx.archivist):
        raise HTTPException(404, "ไม่พบคำขอนี้")
    if r["status"] not in ("new", "picking"):
        raise HTTPException(400, "คำขอนี้ดำเนินการไปแล้ว ยกเลิกไม่ได้")
    ctx.conn.execute("UPDATE requests SET status = 'cancelled', handled_at = ? WHERE id = ?", (now_th(), rid))
    db.audit(ctx.conn, ctx.user["id"], "request_cancel", f"#{rid}")
    return {"ok": True}


# ---------------------------------------------------------------- archivist: queue and pick route

@app.get("/api/queue")
def queue(ctx: Ctx = Depends(staff)):
    reqs = rows(ctx.conn.execute(
        "SELECT * FROM requests WHERE status IN ('new', 'picking') ORDER BY submitted_at"))
    stops: dict[tuple, dict] = {}
    for r in reqs:
        r["cases"] = [case_info(ctx.conn, c, True) for c in json.loads(r["cases"])]
        for c in r["cases"]:
            for h in c["holdings"] or [None]:
                key = (h["collection"], h["box"] or 0) if h else ("ไม่มีในทะเบียนบล็อก", 0)
                stop = stops.setdefault(key, {"collection": key[0], "box": h["box"] if h else None, "items": []})
                stop["items"].append({"request_id": r["id"], "case_no": c["case_no"], "state": c["state"],
                                      "blocks_raw": h["blocks_raw"] if h else None, "requester": r["requester"],
                                      "material": r["material"]})
    def order(k):
        coll, box = k
        return (coll == "ไม่มีในทะเบียนบล็อก", coll[1:3], coll, box)
    route = [stops[k] for k in sorted(stops, key=order)]
    return {"requests": reqs, "route": route}


class StatusIn(BaseModel):
    status: str = Field(pattern="^(picking|sent|partial|not_found|cancelled)$")
    staff_note: str = Field("", max_length=500)
    due_date: str | None = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    sent_cases: list[str] | None = None


@app.post("/api/requests/{rid}/status")
def set_request_status(rid: int, body: StatusIn, ctx: Ctx = Depends(staff)):
    r = ctx.conn.execute("SELECT * FROM requests WHERE id = ?", (rid,)).fetchone()
    if not r:
        raise HTTPException(404, "ไม่พบคำขอนี้")
    if r["status"] not in ("new", "picking"):
        raise HTTPException(400, "คำขอนี้ปิดไปแล้ว")
    cases = json.loads(r["cases"])
    ctx.conn.execute("BEGIN IMMEDIATE")
    try:
        if body.status in ("sent", "partial"):
            sent = [c for c in (body.sent_cases or cases) if c in cases]
            if not sent:
                raise HTTPException(400, "เลือกเคสที่ส่งอย่างน้อย 1 เคส")
            due = body.due_date or (dt.date.fromisoformat(today()) + dt.timedelta(days=DEFAULT_LOAN_DAYS)).isoformat()
            for c in sent:
                ctx.conn.execute(
                    "INSERT INTO loans(case_no, items, material, destination, borrower, user_id, request_id, purpose, "
                    "out_date, due_date, status, origin, created_by) VALUES (?,?,?,?,?,?,?,?,?,?, 'out', 'web', ?)",
                    (c, "ALL", r["material"], r["deliver_to"], r["requester"], r["user_id"], rid, r["purpose"],
                     today(), due, ctx.user["id"]))
            status = "sent" if len(sent) == len(cases) else "partial"
        else:
            status = body.status
        ctx.conn.execute(
            "UPDATE requests SET status = ?, staff_note = ?, handled_by = ?, handled_at = ? WHERE id = ?",
            (status, body.staff_note.strip() or None, ctx.user["id"], now_th(), rid))
        db.audit(ctx.conn, ctx.user["id"], "request_" + status, f"#{rid}")
        ctx.conn.execute("COMMIT")
    except Exception:
        ctx.conn.execute("ROLLBACK")
        raise
    return {"ok": True, "status": status}


# ---------------------------------------------------------------- archivist: loans and returns

class LoanIn(BaseModel):
    case_no: str = Field(max_length=40)
    items: str = Field("ALL", max_length=200)
    material: str = Field("block", max_length=40)
    destination: str = Field(max_length=200)
    borrower: str = Field("", max_length=200)
    purpose: str = Field("", max_length=200)
    due_date: str | None = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")


@app.post("/api/loans")
def new_loan(body: LoanIn, ctx: Ctx = Depends(staff)):
    found = parse_cases(body.case_no, default_prefix="S")
    if not found:
        raise HTTPException(400, "เลขเคสไม่ถูกต้อง")
    cur = ctx.conn.execute(
        "INSERT INTO loans(case_no, items, material, destination, borrower, purpose, out_date, due_date, status, origin, created_by) "
        "VALUES (?,?,?,?,?,?,?,?, 'out', 'web', ?)",
        (found[0], body.items.strip() or "ALL", body.material, body.destination.strip(), body.borrower.strip() or None,
         body.purpose.strip() or None, today(), body.due_date, ctx.user["id"]))
    db.audit(ctx.conn, ctx.user["id"], "loan_out", f"{found[0]} → {body.destination}")
    return {"id": cur.lastrowid, "case": case_info(ctx.conn, found[0], True)}


@app.get("/api/loans")
def list_loans(status: str = "out", ctx: Ctx = Depends(staff)):
    if status == "overdue":
        q, args = "status = 'out' AND due_date < ?", (today(),)
    elif status in ("out", "unknown"):
        q, args = "status = ?", (status,)
    else:
        raise HTTPException(400, "status ไม่ถูกต้อง")
    out = rows(ctx.conn.execute(
        f"SELECT * FROM loans WHERE {q} ORDER BY COALESCE(due_date, out_date, '9999') , case_no LIMIT 2000", args))
    for l in out:
        l["overdue"] = l["status"] == "out" and bool(l["due_date"]) and l["due_date"] < today()
    return {"loans": out}


class LoanAct(BaseModel):
    action: str = Field(pattern="^(return|still_out)$")
    due_date: str | None = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")


@app.post("/api/loans/{lid}")
def loan_action(lid: int, body: LoanAct, ctx: Ctx = Depends(staff)):
    l = ctx.conn.execute("SELECT * FROM loans WHERE id = ?", (lid,)).fetchone()
    if not l:
        raise HTTPException(404, "ไม่พบรายการยืมนี้")
    if body.action == "return":
        if l["status"] == "returned":
            raise HTTPException(400, "รายการนี้คืนแล้ว")
        ctx.conn.execute("UPDATE loans SET status = 'returned', returned_date = ?, checked_by = ?, checked_at = ? WHERE id = ?",
                         (today(), ctx.user["id"], now_th(), lid))
        _close_request_if_done(ctx.conn, l["request_id"])
    else:  # an old Excel record with no return entry: the archivist confirms it is still out
        ctx.conn.execute("UPDATE loans SET status = 'out', due_date = COALESCE(?, due_date), checked_by = ?, checked_at = ? WHERE id = ?",
                         (body.due_date, ctx.user["id"], now_th(), lid))
    db.audit(ctx.conn, ctx.user["id"], "loan_" + body.action, f"#{lid} {l['case_no']}")
    return {"ok": True, "case": case_info(ctx.conn, l["case_no"], True)}


def _close_request_if_done(conn, rid):
    if rid and not conn.execute("SELECT 1 FROM loans WHERE request_id = ? AND status = 'out'", (rid,)).fetchone():
        conn.execute("UPDATE requests SET status = 'returned' WHERE id = ? AND status IN ('sent','partial')", (rid,))


class ReturnIn(BaseModel):
    case_no: str = Field(max_length=40)


@app.post("/api/return")
def return_case(body: ReturnIn, ctx: Ctx = Depends(staff)):
    """Scan one case at the return desk: close its open loans and say which box it goes back to."""
    found = parse_cases(body.case_no, default_prefix="S")
    if not found:
        raise HTTPException(400, "เลขเคสไม่ถูกต้อง")
    case = found[0]
    # 'unknown' too: an old Excel loan with no return entry is settled once the block is physically back
    open_ = rows(ctx.conn.execute("SELECT * FROM loans WHERE case_no = ? AND status IN ('out', 'unknown')", (case,)))
    late = [l for l in open_ if l["status"] == "out" and l["due_date"] and l["due_date"] < today()]
    for l in open_:
        ctx.conn.execute("UPDATE loans SET status = 'returned', returned_date = ?, checked_by = ?, checked_at = ? WHERE id = ?",
                         (today(), ctx.user["id"], now_th(), l["id"]))
        _close_request_if_done(ctx.conn, l["request_id"])
    if open_:
        db.audit(ctx.conn, ctx.user["id"], "return", case)
    return {"case": case_info(ctx.conn, case, True), "closed": len(open_), "late": len(late)}


# ---------------------------------------------------------------- archivist: intake

class HoldingIn(BaseModel):
    case_no: str = Field(max_length=40)
    collection: str = Field(max_length=40)
    box: int = Field(ge=1, le=100000)
    blocks_raw: str = Field(max_length=300)


@app.post("/api/holdings")
def add_holding(body: HoldingIn, ctx: Ctx = Depends(staff)):
    found = parse_cases(body.case_no, default_prefix="S")
    if not found:
        raise HTTPException(400, "เลขเคสไม่ถูกต้อง")
    blocks = expand_blocks(body.blocks_raw)
    if blocks is None:
        raise HTTPException(400, "อ่านรายการบล็อกไม่ออก ใช้รูปแบบ A1-A4,B1")
    cur = ctx.conn.execute(
        "INSERT INTO holdings(case_no, collection, box, intake_date, block_count, blocks_raw, blocks, origin, created_by) "
        "VALUES (?,?,?,?,?,?,?, 'web', ?)",
        (found[0], body.collection.strip(), body.box, today(), len(blocks), body.blocks_raw.strip().upper(),
         json.dumps(blocks), ctx.user["id"]))
    db.audit(ctx.conn, ctx.user["id"], "intake", f"{found[0]} → {body.collection} กล่อง {body.box}")
    return {"id": cur.lastrowid, "case": case_info(ctx.conn, found[0], True)}


@app.delete("/api/holdings/{hid}")
def remove_holding(hid: int, ctx: Ctx = Depends(staff)):
    h = ctx.conn.execute("SELECT * FROM holdings WHERE id = ?", (hid,)).fetchone()
    if not h or h["origin"] != "web":
        raise HTTPException(400, "ลบได้เฉพาะรายการที่รับเข้าผ่านเว็บ (รายการจาก Excel ให้แก้ใน Excel แล้วนำเข้าใหม่)")
    ctx.conn.execute("DELETE FROM holdings WHERE id = ?", (hid,))
    db.audit(ctx.conn, ctx.user["id"], "intake_undo", f"{h['case_no']} กล่อง {h['box']}")
    return {"ok": True}


@app.get("/api/collections")
def collections(ctx: Ctx = Depends(staff)):
    """Each shelf series with its newest box and how full that box is."""
    out = rows(ctx.conn.execute(
        f"""SELECT collection, MAX(box) AS last_box, COUNT(*) AS cases FROM holdings
            WHERE collection IS NOT NULL GROUP BY collection ORDER BY {COLL_ORDER}"""))
    for c in out:
        c["in_last_box"] = ctx.conn.execute(
            "SELECT COUNT(*) FROM holdings WHERE collection = ? AND box = ?", (c["collection"], c["last_box"])).fetchone()[0]
    return {"collections": out}


@app.get("/api/box")
def box_contents(collection: str, box: int, ctx: Ctx = Depends(staff)):
    items = rows(ctx.conn.execute(
        "SELECT id, case_no, blocks_raw, block_count, intake_date, origin FROM holdings WHERE collection = ? AND box = ? "
        "ORDER BY id", (collection, box)))
    out = {r[0] for r in ctx.conn.execute(
        "SELECT case_no FROM loans WHERE status = 'out' AND case_no IN (SELECT case_no FROM holdings WHERE collection = ? AND box = ?)",
        (collection, box))}
    for i in items:
        i["out"] = i["case_no"] in out
    return {"collection": collection, "box": box, "items": items}


# ---------------------------------------------------------------- archivist: Excel import

_previews: "OrderedDict[str, tuple]" = OrderedDict()  # shortcut: kept in memory, so preview and apply must hit the same process; move to a table if the app ever runs as several workers


@app.post("/api/import/preview")
async def import_preview(file: UploadFile = File(...), ctx: Ctx = Depends(staff)):
    if not (file.filename or "").lower().endswith(".xlsx"):
        raise HTTPException(400, "รับเฉพาะไฟล์ .xlsx")
    with tempfile.SpooledTemporaryFile(max_size=MAX_UPLOAD) as tmp:
        size = 0
        while chunk := await file.read(1 << 20):
            size += len(chunk)
            if size > MAX_UPLOAD:
                raise HTTPException(413, "ไฟล์ใหญ่เกิน 40 MB")
            tmp.write(chunk)
        tmp.seek(0)
        try:
            kind, data, rep = importer.read_workbook(tmp)
        except Exception as e:  # a broken or unexpected workbook must not crash the server
            raise HTTPException(400, f"อ่านไฟล์ไม่ได้: {type(e).__name__}")
    token = secrets.token_urlsafe(12)
    _previews[token] = (kind, data, rep, file.filename, time.time(), ctx.user["id"])
    while len(_previews) > 3:
        _previews.popitem(last=False)
    return {"token": token, "kind": kind, "filename": file.filename, "counts": dict(rep.counts),
            "diff": importer.diff(ctx.conn, data), "issues": rep.issues[:1500]}


class ApplyIn(BaseModel):
    token: str = Field(max_length=40)


@app.post("/api/import/apply")
def import_apply(body: ApplyIn, ctx: Ctx = Depends(staff)):
    p = _previews.pop(body.token, None)
    if not p or time.time() - p[4] > 3600:
        raise HTTPException(400, "ตัวอย่างหมดอายุ อัปโหลดไฟล์ใหม่อีกครั้ง")
    kind, data, rep, filename, _, _ = p
    d = importer.diff(ctx.conn, data)
    importer.apply(ctx.conn, data)
    ctx.conn.execute("INSERT INTO imports(user_id, filename, kind, counts, issues) VALUES (?,?,?,?,?)",
                     (ctx.user["id"], filename, kind, json.dumps({**rep.counts, "diff": d}, ensure_ascii=False),
                      json.dumps(rep.issues, ensure_ascii=False)))
    db.audit(ctx.conn, ctx.user["id"], "import", f"{filename} {json.dumps(d, ensure_ascii=False)}")
    return {"ok": True, "diff": d}


@app.get("/api/import/history")
def import_history(ctx: Ctx = Depends(staff)):
    out = rows(ctx.conn.execute("SELECT id, at, filename, kind, counts FROM imports ORDER BY id DESC LIMIT 20"))
    for r in out:
        r["counts"] = json.loads(r["counts"])
    return {"imports": out}


@app.get("/api/import/{iid}/issues")
def import_issues(iid: int, ctx: Ctx = Depends(staff)):
    r = ctx.conn.execute("SELECT issues FROM imports WHERE id = ?", (iid,)).fetchone()
    if not r:
        raise HTTPException(404, "ไม่พบ")
    return {"issues": json.loads(r["issues"])}


# ---------------------------------------------------------------- archivist: people

class UserIn(BaseModel):
    username: str = Field(min_length=3, max_length=40, pattern=r"^[A-Za-z0-9._-]+$")
    display_name: str = Field(min_length=2, max_length=80)
    role: str = Field("borrower", pattern="^(archivist|borrower)$")
    aliases: list[str] = Field(default_factory=list, max_length=20)


@app.get("/api/users")
def list_users(ctx: Ctx = Depends(staff)):
    out = rows(ctx.conn.execute(
        "SELECT id, username, display_name, aliases, role, active, last_login, pw_hash IS NOT NULL AS has_pw FROM users ORDER BY role, display_name"))
    for u in out:
        u["aliases"] = json.loads(u["aliases"] or "[]")
    return {"users": out}


@app.get("/api/requesters")
def requesters(ctx: Ctx = Depends(staff)):
    """Names typed in the old Google Form that no account claims yet, most active first."""
    claimed = set()
    for u in ctx.conn.execute("SELECT display_name, aliases FROM users"):
        claimed |= {u[0], *json.loads(u[1] or "[]")}
    out = [{"name": r[0], "requests": r[1], "last": r[2]} for r in ctx.conn.execute(
        "SELECT requester, COUNT(*), MAX(submitted_at) FROM requests WHERE origin = 'excel' GROUP BY requester ORDER BY COUNT(*) DESC")
        if r[0] not in claimed]
    return {"requesters": out}


@app.post("/api/users")
def create_user(body: UserIn, request: Request, ctx: Ctx = Depends(staff)):
    if ctx.conn.execute("SELECT 1 FROM users WHERE username = ?", (body.username,)).fetchone():
        raise HTTPException(400, "ชื่อผู้ใช้นี้มีแล้ว")
    aliases = [a.strip() for a in body.aliases if a.strip()][:20]
    cur = ctx.conn.execute("INSERT INTO users(username, display_name, aliases, role) VALUES (?,?,?,?)",
                           (body.username, body.display_name.strip(), json.dumps(aliases, ensure_ascii=False), body.role))
    token = auth.new_setup_link(ctx.conn, cur.lastrowid)
    db.audit(ctx.conn, ctx.user["id"], "user_create", f"{body.username} ({body.role})")
    return {"id": cur.lastrowid, "link": f"{_base(request)}/#setup/{token}", "hours": auth.SETUP_HOURS}


def _base(request: Request) -> str:
    return os.environ.get("ARCHIVE_PUBLIC_URL", str(request.base_url).rstrip("/"))


@app.post("/api/users/{uid}/link")
def reset_link(uid: int, request: Request, ctx: Ctx = Depends(staff)):
    u = ctx.conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
    if not u:
        raise HTTPException(404, "ไม่พบผู้ใช้")
    token = auth.new_setup_link(ctx.conn, uid)
    db.audit(ctx.conn, ctx.user["id"], "user_link", u["username"])
    return {"link": f"{_base(request)}/#setup/{token}", "hours": auth.SETUP_HOURS}


class ActiveIn(BaseModel):
    active: bool


@app.post("/api/users/{uid}/active")
def set_active(uid: int, body: ActiveIn, ctx: Ctx = Depends(staff)):
    if uid == ctx.user["id"] and not body.active:
        raise HTTPException(400, "ปิดบัญชีของตัวเองไม่ได้")
    ctx.conn.execute("UPDATE users SET active = ? WHERE id = ?", (int(body.active), uid))
    if not body.active:
        ctx.conn.execute("DELETE FROM sessions WHERE user_id = ?", (uid,))
    db.audit(ctx.conn, ctx.user["id"], "user_active" if body.active else "user_disable", str(uid))
    return {"ok": True}


# ---------------------------------------------------------------- archivist: overview

@app.get("/api/overview")
def overview(ctx: Ctx = Depends(staff)):
    c = ctx.conn
    one = lambda q, *a: c.execute(q, a).fetchone()[0]  # noqa: E731
    months = rows(c.execute(
        "SELECT substr(submitted_at, 1, 7) AS month, COUNT(*) AS n FROM requests "
        "WHERE submitted_at >= date('now', '-12 months', 'start of month') GROUP BY month ORDER BY month"))
    purposes = rows(c.execute(
        "SELECT COALESCE(purpose, '(ไม่ระบุ)') AS purpose, COUNT(*) AS n FROM requests GROUP BY 1 ORDER BY 2 DESC LIMIT 5"))
    return {
        "open_requests": one("SELECT COUNT(*) FROM requests WHERE status IN ('new','picking')"),
        "out": one("SELECT COUNT(*) FROM loans WHERE status = 'out'"),
        "overdue": one("SELECT COUNT(*) FROM loans WHERE status = 'out' AND due_date < ?", today()),
        "unknown": one("SELECT COUNT(*) FROM loans WHERE status = 'unknown'"),
        "cases": one("SELECT COUNT(DISTINCT case_no) FROM holdings"),
        "holdings": one("SELECT COUNT(*) FROM holdings"),
        "requests_total": one("SELECT COUNT(*) FROM requests"),
        "last_import": one("SELECT MAX(at) FROM imports"),
        "months": months, "purposes": purposes,
    }


@app.get("/api/audit")
def audit_log(ctx: Ctx = Depends(staff)):
    return {"audit": rows(ctx.conn.execute(
        "SELECT a.at, a.action, a.detail, u.display_name AS who FROM audit a LEFT JOIN users u ON u.id = a.user_id "
        "ORDER BY a.id DESC LIMIT 300"))}


# ---------------------------------------------------------------- static page

app.mount("/static", StaticFiles(directory=STATIC), name="static")


@app.get("/")
def index():
    return FileResponse(STATIC / "index.html")
