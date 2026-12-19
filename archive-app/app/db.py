"""SQLite storage. One file, no server to run; WAL mode lets readers work while a write runs."""
from __future__ import annotations

import os
import sqlite3
from pathlib import Path

DB_PATH = Path(os.environ.get("ARCHIVE_DB", Path(__file__).resolve().parent.parent / "data" / "archive.db"))

SCHEMA = """
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- One row of the block log = one place where blocks of a case are stored.
-- A case can have more than one holding (blocks added later, outside consult copy).
CREATE TABLE IF NOT EXISTS holdings (
  id           INTEGER PRIMARY KEY,
  case_no      TEXT NOT NULL,          -- canonical, e.g. S67-05678
  collection   TEXT NOT NULL,          -- shelf series, e.g. 'S67 ภายใน', 'S67 นอก', 'X65'
  box          INTEGER,
  intake_date  TEXT,
  block_count  INTEGER,
  blocks_raw   TEXT,                   -- exactly as typed, e.g. 'A1-A7,B1'
  blocks       TEXT,                   -- expanded JSON list, NULL when it cannot be read safely
  outside_ref  TEXT,                   -- number of the sending hospital (consult cases)
  origin       TEXT NOT NULL,          -- 'excel' or 'web'
  src_key      TEXT UNIQUE,            -- sheet + case + occurrence, stable across re-imports
  src_hash     TEXT,                   -- content fingerprint: tells 'changed' from 'unchanged' on re-import
  src_ref      TEXT,                   -- 'sheet!row' for people to find it in Excel
  created_by   INTEGER,
  created_at   TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_hold_case ON holdings(case_no);
CREATE INDEX IF NOT EXISTS ix_hold_box ON holdings(collection, box);

CREATE TABLE IF NOT EXISTS loans (
  id           INTEGER PRIMARY KEY,
  case_no      TEXT NOT NULL,
  items        TEXT,                   -- which blocks/slides, e.g. 'A7', 'ALL'
  material     TEXT,                   -- 'block', 'slide', 'block+slide'
  destination  TEXT,                   -- รักษาต่อ, Out lab, วิจัย, Acro, a doctor's name ...
  borrower     TEXT,
  user_id      INTEGER REFERENCES users(id),
  request_id   INTEGER REFERENCES requests(id),
  purpose      TEXT,
  out_date     TEXT,
  due_date     TEXT,
  returned_date TEXT,
  status       TEXT NOT NULL,          -- 'out', 'returned', 'unknown' (old record with no return entry)
  checked_by   INTEGER,                -- archivist who settled an Excel loan on the web: kept across re-imports
  checked_at   TEXT,
  note         TEXT,
  origin       TEXT NOT NULL,
  src_key      TEXT UNIQUE,
  src_hash     TEXT,
  src_ref      TEXT,
  created_by   INTEGER,
  created_at   TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_loan_case ON loans(case_no);
CREATE INDEX IF NOT EXISTS ix_loan_status ON loans(status);

CREATE TABLE IF NOT EXISTS requests (
  id           INTEGER PRIMARY KEY,
  submitted_at TEXT NOT NULL,
  requester    TEXT NOT NULL,
  user_id      INTEGER REFERENCES users(id),
  cases        TEXT NOT NULL,          -- JSON list of canonical case numbers
  cases_raw    TEXT,
  material     TEXT,                   -- All, H&E, IHC, Block ...
  deliver_to   TEXT,
  purpose      TEXT,
  note         TEXT,
  status       TEXT NOT NULL,          -- new, picking, sent, partial, not_found, returned, cancelled, history
  staff_note   TEXT,
  handled_by   INTEGER,
  handled_at   TEXT,
  origin       TEXT NOT NULL,
  src_key      TEXT UNIQUE,
  src_hash     TEXT,
  src_ref      TEXT
);
CREATE INDEX IF NOT EXISTS ix_req_status ON requests(status);
CREATE INDEX IF NOT EXISTS ix_req_user ON requests(user_id);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  username      TEXT UNIQUE NOT NULL COLLATE NOCASE,
  display_name  TEXT NOT NULL,
  aliases       TEXT DEFAULT '[]',     -- names this person used in the old Google Form
  role          TEXT NOT NULL CHECK (role IN ('archivist', 'borrower')),
  pw_hash       TEXT,
  active        INTEGER NOT NULL DEFAULT 1,
  failed        INTEGER NOT NULL DEFAULT 0,
  locked_until  TEXT,
  created_at    TEXT DEFAULT (datetime('now')),
  last_login    TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf        TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS setup_links (
  token_hash  TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit (
  id       INTEGER PRIMARY KEY,
  at       TEXT DEFAULT (datetime('now')),
  user_id  INTEGER,
  action   TEXT NOT NULL,
  detail   TEXT
);

CREATE TABLE IF NOT EXISTS imports (
  id        INTEGER PRIMARY KEY,
  at        TEXT DEFAULT (datetime('now')),
  user_id   INTEGER,
  filename  TEXT,
  kind      TEXT,
  counts    TEXT,
  issues    TEXT
);
"""


def connect(path: Path | str | None = None, init: bool = False) -> sqlite3.Connection:
    """One connection per request. isolation_level=None: we write BEGIN/COMMIT ourselves."""
    p = Path(path or DB_PATH)
    p.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(p, isolation_level=None, timeout=15, check_same_thread=False)  # one request = one connection, but FastAPI may hop threads inside it
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 15000")
    if init:
        conn.executescript(SCHEMA)
        cols = {r[1] for r in conn.execute("PRAGMA table_info(loans)")}
        for col in ("checked_by INTEGER", "checked_at TEXT"):  # databases made before these columns existed
            if col.split()[0] not in cols:
                conn.execute(f"ALTER TABLE loans ADD COLUMN {col}")
    return conn


def audit(conn, user_id, action, detail=""):
    conn.execute("INSERT INTO audit(user_id, action, detail) VALUES (?,?,?)", (user_id, action, detail))
