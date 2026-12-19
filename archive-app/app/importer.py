"""Read the archive's two Excel workbooks into rows for the database.

Excel stays the source of truth for history: every re-import replaces the rows
that came from Excel and leaves rows made on the website alone. Nothing is
guessed. A cell that cannot be read is kept as typed and listed as an issue.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import re
from collections import Counter

import openpyxl

from .ids import box_header, expand_blocks, number_in_series, parse_cases, parse_date

HOLD_COLS = ("case_no", "collection", "box", "intake_date", "block_count", "blocks_raw", "blocks", "outside_ref")
LOAN_COLS = ("case_no", "items", "material", "destination", "borrower", "purpose", "out_date", "returned_date", "status", "note")
REQ_COLS = ("submitted_at", "requester", "cases", "cases_raw", "material", "deliver_to", "purpose", "status")


def _txt(v):
    if v is None:
        return ""
    if isinstance(v, float) and v == int(v):
        v = int(v)
    if isinstance(v, (dt.datetime, dt.date)):
        return v.strftime("%Y-%m-%d")
    return re.sub(r"\s+", " ", str(v)).strip()


def _hash(row: dict, cols) -> str:
    return hashlib.sha1(json.dumps([row.get(c) for c in cols], ensure_ascii=False, default=str).encode()).hexdigest()[:16]


class Report:
    def __init__(self):
        self.issues: list[dict] = []
        self.counts: Counter = Counter()

    def add(self, level, sheet, row, msg, raw=""):
        self.counts[f"issue_{level}"] += 1
        if len(self.issues) < 5000:
            self.issues.append({"level": level, "sheet": sheet, "row": row, "msg": msg, "raw": _txt(raw)[:120]})


# ---------------------------------------------------------------- block workbook

def _material(v):
    t = _txt(v).upper().replace(" ", "")
    if not t:
        return None
    if "S" in t.replace("BLOCK", "") or "SLIDE" in t or "SIDE" in t:
        return "block+slide" if "B" in t else "slide"
    return "block"


def _columns(header):
    """Find columns by their header text; the yearly sheets do not share one layout."""
    h = [_txt(x).lower() for x in header]
    col = {}
    for i, t in enumerate(h):
        if i == 0 or not t:
            continue
        is_date = t.startswith(("ว/ด/ป", "วันที่"))  # 'ว/ด/ป ที่ขอยืมบล็อคไปข้างนอก' is a date, not the destination
        if not is_date and ("ยืมบล็อคไปข้างนอก" in t or "ห้องที่ขอค้น" in t):
            col.setdefault("dest", i)
        elif t.startswith("จำนวน บล็อค"):
            col.setdefault("items", i)
        elif "block หรือ slide" in t:
            col.setdefault("material", i)
        elif "หมายเหตุ" in t:
            col.setdefault("note", i)
        elif "คืน" in t:
            col.setdefault("ret", i)
        elif "ขอยืม" in t or "ขอค้น" in t or t == "วันที่ยืม":
            if "out" in col:
                col.setdefault("ret", i)  # S66 นอก repeats the out header over the return column
            else:
                col["out"] = i
        elif t in ("number",):
            col.setdefault("outside", i)
        elif t == "จำนวน":
            col.setdefault("count", i)
        elif t in ("บล็อก", "รายละเอียด", "รายละเอียดบล็อก"):
            col.setdefault("blocks", i)
        elif i == 1:
            col["case"] = 1
    col.setdefault("case", 1)
    return col, set(h)


def _series(title: str, header_case: str):
    """('บล็อกภายใน S67-', 'S67-') -> ('S', '67', 'S67 ภายใน')."""
    m = re.search(r"([A-Z]+)(\d{2})", header_case.upper()) or re.search(r"([A-Z]+)(\d{2})", title.upper())
    if not m:
        return None
    p, yy = m.group(1), m.group(2)
    kind = "นอก" if "นอก" in title else "ภายใน" if "ภายใน" in title else "รวม" if "รวม" in title else ""
    return p, yy, f"{p}{yy} {kind}".strip()


def read_block_book(wb, rep: Report):
    holdings, loans = [], []
    for ws in wb.worksheets:
        title = ws.title.strip()
        rows = ws.iter_rows(values_only=True)
        header = next(rows, None)
        if not header:
            continue
        if "รักษาต่อ" in title or "วิจัย" in title:
            loans += _treatment_sheet(title, rows, rep)
            continue
        col, header_text = _columns(header)
        ser = _series(title, _txt(header[1]) if len(header) > 1 else "")
        if not ser:
            rep.add("error", title, 1, "ไม่รู้ว่าชีตนี้เป็นเลขชุดไหน ข้ามทั้งชีต")
            continue
        prefix, yy, collection = ser
        title_ser = re.search(r"([A-Z]+)(\d{2})", title.upper())
        if title_ser and title_ser.group(0) != f"{prefix}{yy}":
            rep.add("warn", title, 1, f"ชื่อชีตบอก {title_ser.group(0)} แต่หัวคอลัมน์บอก {prefix}{yy}- ใช้ตามหัวคอลัมน์")
        box, box_dates, occ = None, {}, Counter()
        for r_i, r in enumerate(rows, start=2):
            r = tuple(r) + (None,) * 16
            if not any(_txt(c) for c in r[:12]):
                continue
            # box column: '167 14/06/67' opens a box, 167.0 continues it, blank = not written
            if _txt(r[0]):
                no, date, note = box_header(r[0])
                if no is None and note:
                    rep.add("warn", title, r_i, note, r[0])
                if date:
                    box_dates[no] = date
                elif note and no is not None:
                    rep.add("warn", title, r_i, note, r[0])
                box_r = no
                box = no if no is not None else box
            else:
                box_r = None
            case = number_in_series(r[col["case"]], prefix, yy)
            if not case:
                if _txt(r[col["case"]]) or _txt(r[col.get("blocks", 3)]):
                    rep.add("error", title, r_i, "อ่านเลขเคสไม่ได้ ไม่ได้นำเข้าแถวนี้", r[col["case"]])
                continue
            if box_r is None:
                rep.add("warn", title, r_i, f"ไม่ได้กรอกเลขกล่อง (แถวก่อนหน้าเป็นกล่อง {box})", "")
            occ[case] += 1
            raw_blocks = _txt(r[col["blocks"]]) if "blocks" in col else ""
            blocks = expand_blocks(raw_blocks)
            count = r[col["count"]] if "count" in col else None
            count = int(count) if isinstance(count, (int, float)) and count == int(count) else None
            if raw_blocks and blocks is None:
                rep.add("warn", title, r_i, "อ่านรายการบล็อกไม่ออก เก็บตามที่พิมพ์", raw_blocks)
            elif blocks and count and len(blocks) != count:
                rep.add("info", title, r_i, f"จำนวน {count} ไม่ตรงกับรายการบล็อก ({len(blocks)})", raw_blocks)
            h = {
                "case_no": case, "collection": collection, "box": box_r,
                "intake_date": box_dates.get(box_r), "block_count": count, "blocks_raw": raw_blocks or None,
                "blocks": json.dumps(blocks) if blocks else None,
                "outside_ref": _txt(r[col["outside"]]) or None if "outside" in col else None,
                "src_key": f"{title}|{case}|{occ[case]}", "src_ref": f"{title}!{r_i}",
            }
            h["src_hash"] = _hash(h, HOLD_COLS)
            holdings.append(h)
            loan = _loan_from_row(title, r_i, r, col, header_text, case, occ[case], rep)
            if loan:
                loans.append(loan)
        rep.counts[f"sheet:{title}"] = sum(1 for h in holdings if h["src_ref"].startswith(title + "!"))
    return holdings, loans


def _loan_from_row(title, r_i, r, col, header_text, case, occ, rep):
    cells = {k: r[i] for k, i in col.items() if k in ("dest", "items", "material", "out", "ret", "note")}
    cells = {k: v for k, v in cells.items() if _txt(v) and _txt(v).lower() not in header_text}
    if not cells:
        return None
    out_iso, out_note = parse_date(cells.get("out"))
    if not out_iso:  # 'อาจารย์ปิติเบิก 19/1/2569' sometimes sits in another loan column
        for k in ("items", "dest", "note", "material"):
            iso, _ = parse_date(_txt(cells.get(k))) if "/" in _txt(cells.get(k)) else (None, None)
            if iso:
                out_iso = iso
                break
    ret_txt = _txt(cells.get("ret"))
    ret_iso, _ = parse_date(cells.get("ret")) if ret_txt else (None, None)
    notes = [_txt(cells.get("note"))]
    if out_note and cells.get("out") is not None:
        notes.append(f"วันที่ยืมตามที่พิมพ์: {_txt(cells.get('out'))}")
        if not out_iso:
            rep.add("info", title, r_i, out_note, cells.get("out"))
    items = _txt(cells.get("items")) or None
    out_raw = _txt(cells.get("out"))
    if out_raw and "/" in out_raw and not cells.get("items"):  # S65: '5A 6/6/65' = blocks + date
        items = out_raw.split(" ")[0] if re.match(r"^[0-9A-Z,\-]+ ", out_raw.upper()) else None
    if "ยังไม่" in ret_txt:
        status = "out"
    elif ret_txt:
        status = "returned"
        if not ret_iso:
            notes.append(f"คืน: {ret_txt}")
    else:
        status = "unknown"
    loan = {
        "case_no": case, "items": items, "material": _material(cells.get("material")),
        "destination": _txt(cells.get("dest")) or ("ค้นภายใน" if "ขอค้น" in str(title) or title.endswith("S65") else None),
        "borrower": None, "purpose": None, "out_date": out_iso, "returned_date": ret_iso, "status": status,
        "note": " · ".join(n for n in notes if n) or None,
        "src_key": f"loan|{title}|{case}|{occ}", "src_ref": f"{title}!{r_i}",
    }
    loan["src_hash"] = _hash(loan, LOAN_COLS)
    return loan


def _treatment_sheet(title, rows, rep):
    """'รักษาต่อ-วิจัย': SN, BLOCK, SLIDE, DATE, purpose, NAME."""
    out, occ = [], Counter()
    for r_i, r in enumerate(rows, start=2):
        r = tuple(r) + (None,) * 6
        if not any(_txt(c) for c in r[:6]):
            continue
        cases = parse_cases(r[0], default_prefix="S")
        if not cases:
            rep.add("error", title, r_i, "อ่านเลขเคสไม่ได้ ไม่ได้นำเข้าแถวนี้", r[0])
            continue
        iso, note = parse_date(r[3])
        if not iso and _txt(r[3]):
            rep.add("info", title, r_i, note or "อ่านวันที่ไม่ได้", r[3])
        for case in cases:
            occ[case] += 1
            loan = {
                "case_no": case, "items": _txt(r[1]) or None, "material": _material(r[2]),
                "destination": _txt(r[4]) or None, "borrower": _txt(r[5]) or None, "purpose": _txt(r[4]) or None,
                "out_date": iso, "returned_date": None, "status": "unknown",
                "note": f"วันที่ตามที่พิมพ์: {_txt(r[3])}" if note else None,
                "src_key": f"loan|{title}|{case}|{occ[case]}", "src_ref": f"{title}!{r_i}",
            }
            loan["src_hash"] = _hash(loan, LOAN_COLS)
            out.append(loan)
    return out


# ---------------------------------------------------------------- request form workbook

def read_request_book(wb, rep: Report):
    ws = wb["Form Responses 1"]
    rows = ws.iter_rows(values_only=True)
    header = [_txt(h).lower() for h in next(rows)]

    def find(*keys):
        for i, h in enumerate(header):
            if any(k in h for k in keys):
                return i
        return None

    c_name, c_case = find("ชื่อ"), find("surgical")
    c_type, c_to, c_why = find("ประเภท"), find("จุดสำหรับส่ง"), find("จุดประสงค์")
    out, seen = [], Counter()
    for r_i, r in enumerate(rows, start=2):
        r = tuple(r) + (None,) * 8
        ts = r[0]
        if not isinstance(ts, dt.datetime):
            if any(_txt(c) for c in r[1:7]):
                rep.add("error", "Form Responses 1", r_i, "ไม่มีเวลาส่งแบบฟอร์ม ไม่ได้นำเข้าแถวนี้", r[1])
            continue
        raw = _txt(r[c_case])
        cases = parse_cases(raw, default_prefix="S")
        if not cases:
            rep.add("warn", "Form Responses 1", r_i, "อ่านเลขเคสไม่ได้ เก็บตามที่พิมพ์", raw)
        key = f"form|{ts:%Y-%m-%dT%H:%M:%S}|{_txt(r[c_name])}"
        seen[key] += 1
        req = {
            "submitted_at": ts.strftime("%Y-%m-%d %H:%M:%S"), "requester": _txt(r[c_name]) or "(ไม่ระบุชื่อ)",
            "cases": json.dumps(cases), "cases_raw": raw, "material": _txt(r[c_type]) or None,
            "deliver_to": _txt(r[c_to]) or None, "purpose": _txt(r[c_why]) or None, "status": "history",
            "src_key": f"{key}|{seen[key]}", "src_ref": f"Form Responses 1!{r_i}",
        }
        req["src_hash"] = _hash(req, REQ_COLS)
        out.append(req)
    return out


# ---------------------------------------------------------------- entry points

def read_workbook(path_or_file):
    """Returns (kind, {'holdings': [...], 'loans': [...]} or {'requests': [...]}, Report)."""
    wb = openpyxl.load_workbook(path_or_file, read_only=True, data_only=True)
    rep = Report()
    try:
        if "Form Responses 1" in wb.sheetnames:
            reqs = read_request_book(wb, rep)
            rep.counts["requests"] = len(reqs)
            return "requests", {"requests": reqs}, rep
        holdings, loans = read_block_book(wb, rep)
        rep.counts["holdings"], rep.counts["loans"] = len(holdings), len(loans)
        return "blocks", {"holdings": holdings, "loans": loans}, rep
    finally:
        wb.close()


TABLES = {"holdings": HOLD_COLS, "loans": LOAN_COLS, "requests": REQ_COLS}


def diff(conn, data: dict) -> dict:
    """What a re-import would change, per table: added / changed / unchanged / removed."""
    out = {}
    for table, rows in data.items():
        old = dict(conn.execute(f"SELECT src_key, src_hash FROM {table} WHERE origin='excel'").fetchall())
        new = {r["src_key"]: r["src_hash"] for r in rows}
        out[table] = {
            "added": sum(1 for k in new if k not in old),
            "changed": sum(1 for k, h in new.items() if k in old and old[k] != h),
            "unchanged": sum(1 for k, h in new.items() if old.get(k) == h),
            "removed": sum(1 for k in old if k not in new),
        }
    return out


def apply(conn, data: dict):
    """Replace every Excel-born row of these tables in one transaction.
    Rows made on the website (origin='web') are never touched."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        for table, rows in data.items():
            cols = TABLES[table] + ("src_key", "src_hash", "src_ref")
            kept = []
            if table == "loans":  # what the archivist settled on the web outlives the Excel row it came from
                kept = conn.execute(
                    "SELECT status, returned_date, due_date, checked_by, checked_at, src_key FROM loans "
                    "WHERE origin='excel' AND checked_by IS NOT NULL").fetchall()
            conn.execute(f"DELETE FROM {table} WHERE origin='excel'")
            conn.executemany(
                f"INSERT INTO {table} ({', '.join(cols)}, origin) VALUES ({', '.join('?' * len(cols))}, 'excel')",
                [tuple(r.get(c) for c in cols) for r in rows],
            )
            conn.executemany(
                "UPDATE loans SET status=?, returned_date=?, due_date=?, checked_by=?, checked_at=? WHERE src_key=?",
                [tuple(k) for k in kept])
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise
