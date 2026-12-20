"""Command line for the person who installs the system.

  python -m app.manage import <file.xlsx> [...]        load or refresh data from Excel
  python -m app.manage archivist <username> "<name>"   create the archivist account, print a setup link
  python -m app.manage link <username>                 print a new setup link (forgotten password)
  python -m app.manage issues <file.xlsx> > out.csv    list every cell the importer could not read
  python -m app.manage serve [port]                    run the website for real use (default port 8000)
  python -m app.manage backup [folder] [keep]          safe copy of the database while it runs (default data/backups, keep 30)
"""
from __future__ import annotations

import csv
import datetime as dt
import json
import os
import sqlite3
import sys
from pathlib import Path

from . import auth, db, importer


def main(argv):
    sys.stdout.reconfigure(encoding="utf-8")
    if not argv:
        print(__doc__)
        return 1
    cmd, args = argv[0], argv[1:]
    if cmd == "serve":
        return serve(int(args[0]) if args else 8000)
    if cmd == "backup":
        return backup(Path(args[0]) if args else db.DB_PATH.parent / "backups", int(args[1]) if len(args) > 1 else 30)
    conn = db.connect(init=True)
    base = os.environ.get("ARCHIVE_PUBLIC_URL", "http://localhost:8000")
    if cmd == "import":
        for path in args:
            kind, data, rep = importer.read_workbook(path)
            d = importer.diff(conn, data)
            importer.apply(conn, data)
            conn.execute("INSERT INTO imports(filename, kind, counts, issues) VALUES (?,?,?,?)",
                         (os.path.basename(path), kind, json.dumps({**rep.counts, "diff": d}, ensure_ascii=False),
                          json.dumps(rep.issues, ensure_ascii=False)))
            print(f"{os.path.basename(path)}: {kind}", json.dumps(d, ensure_ascii=False))
            print("  issues:", {k: v for k, v in rep.counts.items() if k.startswith("issue_")})
    elif cmd == "archivist" and len(args) == 2:
        cur = conn.execute("INSERT INTO users(username, display_name, role) VALUES (?,?, 'archivist')", (args[0], args[1]))
        print("เปิดลิงก์นี้เพื่อตั้งรหัสผ่าน (ใช้ได้ 72 ชั่วโมง):")
        print(f"{base}/#setup/{auth.new_setup_link(conn, cur.lastrowid)}")
    elif cmd == "link" and len(args) == 1:
        u = conn.execute("SELECT id FROM users WHERE username = ?", (args[0],)).fetchone()
        if not u:
            print("ไม่พบผู้ใช้", args[0])
            return 1
        print(f"{base}/#setup/{auth.new_setup_link(conn, u['id'])}")
    elif cmd == "issues":
        w = csv.writer(sys.stdout)
        w.writerow(["file", "level", "sheet", "row", "message", "cell"])
        for path in args:
            _, _, rep = importer.read_workbook(path)
            for i in rep.issues:
                w.writerow([os.path.basename(path), i["level"], i["sheet"], i["row"], i["msg"], i["raw"]])
    else:
        print(__doc__)
        return 1
    return 0


def serve(port: int) -> int:
    import uvicorn
    # 127.0.0.1 only: nobody on the network reaches the app directly, only through Cloudflare Tunnel.
    # Proxy headers are trusted from 127.0.0.1 (cloudflared) so the login limits see each visitor's own address.
    # One worker: login limits and import previews live in this process.
    uvicorn.run("app.main:app", host="127.0.0.1", port=port, workers=1, proxy_headers=True,
                forwarded_allow_ips="127.0.0.1", server_header=False, log_level="info",
                access_log=False)  # URLs hold case numbers; who did what is in the audit table instead
    return 0


def backup(folder: Path, keep: int) -> int:
    """SQLite's own online backup: a consistent copy even while people are using the website."""
    folder.mkdir(parents=True, exist_ok=True)
    dest = folder / f"archive-{dt.datetime.now():%Y%m%d-%H%M%S}.db"
    src = sqlite3.connect(db.DB_PATH)
    out = sqlite3.connect(dest)
    try:
        src.backup(out)
        ok = out.execute("PRAGMA integrity_check").fetchone()[0]
        n = out.execute("SELECT COUNT(*) FROM holdings").fetchone()[0]
    finally:
        out.close()
        src.close()
    if ok != "ok":
        print("สำรองข้อมูลแล้วแต่ไฟล์เสีย:", ok)
        return 1
    old = sorted(folder.glob("archive-*.db"))[:-keep] if keep > 0 else []
    for f in old:  # only our own dated copies in this folder
        f.unlink()
    print(f"สำรองแล้ว {dest} ({dest.stat().st_size // 1024 // 1024} MB, holdings {n:,} แถว, ลบสำเนาเก่า {len(old)} ไฟล์)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
