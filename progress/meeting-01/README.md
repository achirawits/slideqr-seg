# Progress ครั้งที่ 1 (ทบทวนผล RM + วิเคราะห์ Gap)

ไฟล์สำหรับนัดที่ปรึกษาครั้งที่ 1 ตัวเลขทุกตัวมาจากภาพสังเคราะห์
(`docs/results_synthetic.md` และ `docs/results_rerun_2026-11-27.md`)

| ไฟล์ | คืออะไร |
|---|---|
| `G##_SlideQR_Progress.pptx` | สไลด์ 7 หน้าหลัก (นำเสนอ 5 นาที) + Appendix 7 หน้า หน้าตาแบบเดียวกับสไลด์ RM · import เข้า Canva ได้ (Create a design → Import file) |
| `G##_SlideQR_บทพูด_Progress1.pdf` | บทพูดแบ่ง 2 คน (หน้า 1–4 / 5–7) + คำถามที่อาจารย์น่าจะถาม 8 ข้อพร้อมแนวตอบ |
| `rerun.sh` | สคริปต์ rerun YOLO11n + Mask R-CNN ที่ใช้ยืนยันผล RM (รันใน WSL ที่ `~/slideqr-seg`) |
| `src/` | โค้ดสร้างสไลด์ (`build_rm.js`, pptxgenjs 4.0.1) และบทพูด (`script.html` → `to_pdf.py`) |

ก่อนส่งอาจารย์: แก้ G## และ [วันที่นัด] ในหน้าปก แล้วตั้งชื่อไฟล์เป็น `G##_ชื่อโครงงาน_Progress`

## สร้างไฟล์ใหม่ (ถ้าแก้เนื้อหา)

ฟอนต์ที่ใช้: Noto Serif Thai (หัวข้อ), IBM Plex Sans Thai (เนื้อหา), Noto Serif (ตัวอังกฤษในหัวข้อของบทพูด)

```
cd progress/meeting-01/src
npm install
node build_rm.js            # ต้องมีรูปใน src/images/ (ดูด้านล่าง)
python strip_dirs.py G##_SlideQR_Progress.pptx
python to_pdf.py            # บทพูด: ต้องมี playwright + chromium
```

รูปใน `src/images/` (`03-code-zoom.png`, `06-cad.png`, `07-read-strip.png`) ไม่ได้อยู่ในรีโป
เพราะ `.gitignore` ห้าม commit ไฟล์รูปทุกชนิด (กันภาพจริงที่มีเลขผู้ป่วยหลุด)
รูปทั้งสามเป็นภาพสังเคราะห์และแบบ CAD ที่ตัดมาจากสไลด์ RM หน้า 4, 14 และ 13
