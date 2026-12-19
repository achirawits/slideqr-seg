"""Parsing rules for the archive's hand-typed Excel cells.

Every rule here was derived from the real workbooks (see docs/DATA_NOTES.md).
A parser never invents a value: when a cell cannot be read it returns None and
the caller keeps the raw text and records an issue for the archivist to check.
"""
from __future__ import annotations

import datetime as dt
import re

# ---------------------------------------------------------------- surgical numbers

# S67-05678, s67-1234, SN64-03333, CB68-0012, M67-00002, X65-123, S670001234
_CASE = re.compile(r"\b([A-Z]{1,3})\s*(\d{2})\s*-\s*0*(\d{1,6})(?!\d)|\b([A-Z]{1,3})(\d{2})(\d{4,7})(?!\d)")


def case_key(prefix: str, yy: str | int, num: int) -> str:
    """One spelling per case: S67-1234 and s67-01234 are the same case."""
    return f"{prefix.upper()}{int(yy):02d}-{int(num):05d}"


def parse_cases(raw, default_prefix: str | None = None) -> list[str]:
    """All case numbers in a cell. A bare '67-05678' gets default_prefix if given."""
    if raw is None:
        return []
    text = str(raw).upper().replace("–", "-")
    found = []  # (position, case)
    for m in _CASE.finditer(text):
        if m.group(1):
            found.append((m.start(), case_key(m.group(1), m.group(2), int(m.group(3)))))
        else:
            found.append((m.start(), case_key(m.group(4), m.group(5), int(m.group(6)))))
        text = text[:m.start()] + " " * (m.end() - m.start()) + text[m.end():]  # same length: positions stay valid
    if default_prefix:  # 'S67-1, 67-3': the bare one belongs to the default series
        for m in re.finditer(r"(?<![\w-])(\d{2})-0*(\d{1,6})(?!\d)", text):
            found.append((m.start(), case_key(default_prefix, m.group(1), int(m.group(2)))))
    return list(dict.fromkeys(c for _, c in sorted(found)))  # reading order, no repeats


def number_in_series(value, prefix: str, yy: str) -> str | None:
    """Block sheets store only the running number (4321.0) under a header like 'S65-'.
    A few rows hold a full number from another series (CB68-0012, M67-00002) instead."""
    if value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        if value != int(value) or value <= 0:
            return None  # 9999.99999 is a typo, not a case number
        return case_key(prefix, yy, int(value))
    found = parse_cases(value)
    if found:
        return found[0]
    s = str(value).strip()
    return case_key(prefix, yy, int(s)) if s.isdigit() else None


# ---------------------------------------------------------------- block lists

_LABEL = re.compile(r"^(?:([A-Z])(\d{1,3})|(\d{1,3})([A-Z]))$")


def _label(tok: str):
    m = _LABEL.match(tok)
    if not m:
        return None
    if m.group(1):
        return ("LN", m.group(1), int(m.group(2)))  # A12
    return ("NL", m.group(4), int(m.group(3)))  # 12A (older sheets)


def _fmt(style, letter, n):
    return f"{letter}{n}" if style == "LN" else f"{n}{letter}"


def expand_blocks(spec) -> list[str] | None:
    """'A1-A4,B1' -> [A1, A2, A3, A4, B1]; '1A-5A' -> [1A..5A]; '1A-1M' -> [1A..1M].
    Returns None when the spec cannot be read without guessing (e.g. '1A-3E')."""
    if spec is None:
        return None
    text = str(spec).upper().replace(" ", "").replace("–", "-")
    if not text:
        return None
    out = []
    for tok in filter(None, text.split(",")):
        if "-" not in tok:
            lab = _label(tok)
            if not lab:
                return None
            out.append(tok)
            continue
        a, _, b = tok.partition("-")
        la, lb = _label(a), _label(b)
        if not la or not lb or la[0] != lb[0]:
            return None
        style = la[0]
        if la[1] == lb[1] and la[2] <= lb[2]:  # same letter: number runs
            out += [_fmt(style, la[1], n) for n in range(la[2], lb[2] + 1)]
        elif la[2] == lb[2] and la[1] <= lb[1]:  # same number: letter runs
            out += [_fmt(style, chr(c), la[2]) for c in range(ord(la[1]), ord(lb[1]) + 1)]
        else:
            return None
        if len(out) > 500:
            return None
    return list(dict.fromkeys(out))


# ---------------------------------------------------------------- dates

_DMY = re.compile(r"(\d{1,2})\s*/\s*(\d{1,2})\s*/\s*(\d{2,4})")


def _year(y: int) -> int | None:
    if y < 100:
        y += 2500  # 67 -> 2567 (staff type Buddhist years)
    if y > 2400:
        y -= 543
    return y if 2000 <= y <= 2100 else None


def parse_date(value) -> tuple[str | None, str | None]:
    """Returns (ISO date or None, note or None).

    Excel on the archive PC reads typed dates as month/day. A Thai date typed as
    '9/5/2567' (9 May) was stored as 5 Sept 2567. Proof in the data: of 388 stored
    dates with a Buddhist year, 387 have a "day" of 12 or less. So stored dates with
    a Buddhist year or a 2-digit year are swapped back; dates with a normal
    Christian year were entered correctly and are kept."""
    if value is None or value == "":
        return None, None
    if isinstance(value, dt.datetime) or isinstance(value, dt.date):
        y = value.year
        if y > 2400 or y < 1990:
            real_year = _year(y - 1900 if y < 1990 else y)
            try:
                return dt.date(real_year, value.day, value.month).isoformat(), "สลับวัน/เดือนที่ Excel อ่านผิด"
            except (TypeError, ValueError):
                return None, f"วันที่อ่านไม่ได้: {value:%Y-%m-%d}"
        return dt.date(y, value.month, value.day).isoformat(), None
    m = _DMY.search(str(value))
    if not m:
        return None, f"ไม่มีวันที่ในข้อความ: {value}"
    d, mo, y = int(m.group(1)), int(m.group(2)), _year(int(m.group(3)))
    try:
        return dt.date(y, mo, d).isoformat(), None
    except (TypeError, ValueError):
        return None, f"วันที่ผิดรูปแบบ: {m.group(0)}"


def box_header(value) -> tuple[int | None, str | None, str | None]:
    """'167 14/06/67' -> (167, '2024-06-14', None); 1.0 -> (1, None, None)."""
    if value is None or value == "":
        return None, None, None
    if isinstance(value, (int, float)):
        return (int(value), None, None) if value == int(value) else (None, None, None)
    text = str(value).strip()
    m = re.match(r"(\d+)\s+(.*)$", text)  # '167 14/06/67'
    if m and not _DMY.match(text):
        iso, note = parse_date(m.group(2))
        return int(m.group(1)), iso, note
    m = re.match(r"(\d{1,2}/\d{1,2}/\d{2,4})\s+(\d+)$", text)  # '18/11/65 165': date typed first
    if m:
        iso, note = parse_date(m.group(1))
        return int(m.group(2)), iso, note
    return None, None, f"อ่านเลขกล่องไม่ได้: {value}"
