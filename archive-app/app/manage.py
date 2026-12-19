"""Command line for the person who installs the system.

  python -m app.manage import <file.xlsx> [...]        load or refresh data from Excel
  python -m app.manage archivist <username> "<name>"   create the archivist account, print a setup link
  python -m app.manage link <username>                 print a new setup link (forgotten password)
  python -m app.manage issues <file.xlsx> > out.csv    list every cell the importer could not read
"""
from __future__ import annotations

import csv
import json
import os
import sys

from . import auth, db, importer


def main(argv):
    sys.stdout.reconfigure(encoding="utf-8")
    if not argv:
        print(__doc__)
        return 1
    cmd, args = argv[0], argv[1:]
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


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
