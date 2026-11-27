// Meeting-1 progress deck in the visual style of the team's own RM deck (SlideQR_RM.pdf):
// off-white page, Noto Serif Thai headings, IBM Plex Sans Thai body, one red-brown accent,
// thin rules instead of boxes, page label bottom right.
// 7 main slides for the 5-minute talk (one point each: read the red phrases in order and the
// story still holds), then an appendix for questions.
// Geometry is the RM PDF page (1440 x 810 pt) scaled to LAYOUT_WIDE (13.333 x 7.5 in).
// Numbers come from docs/results_synthetic.md and docs/results_rerun_2026-11-27.md (synthetic images).
const path = require("path");
const pptxgen = require("pptxgenjs");

const OUT = "G##_SlideQR_Progress.pptx";
const IMG = (f) => path.join(__dirname, "images", f);

const SERIF = "Noto Serif Thai";
const SANS = "IBM Plex Sans Thai";
const K = { paper: "FBFAF7", ink: "1D1D1B", accent: "A8361F", muted: "5F5E5A", faint: "9A9892", rule: "D8D6D0", dark: "6F6D67" };

const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE";
pres.theme = { headFontFace: SERIF, bodyFontFace: SANS };
pres.title = "SlideQR Progress - Meeting 1";

const X0 = 0.667, XR = 12.667, W = XR - X0;
const MAIN = 7, APPX = 7;
let mainNo = 0, appxNo = 0;

pres.defineSlideMaster({ title: "RM", background: { color: K.paper }, objects: [] });

// ------------------------------------------------------------------ helpers
// fontFace on every run so Thai is also written as the complex-script font
const T = (s, text, o) => s.addText(text, Object.assign({ fontFace: SANS, fontSize: 15, color: K.ink, margin: 0, valign: "top" }, o));
const newSlide = (notes, appendix) => {
  const s = pres.addSlide({ masterName: "RM" });
  const label = appendix ? `Appendix ${++appxNo} / ${APPX}` : `${++mainNo} / ${MAIN}`;
  T(s, label, { x: XR - 2.0, y: 6.95, w: 2.0, h: 0.25, fontSize: 9, bold: true, align: "right" });
  if (notes) s.addNotes(notes);
  return s;
};
const title = (s, text, o) => T(s, text, Object.assign({ x: X0, y: 0.22, w: W, h: 0.85, fontFace: SERIF, fontSize: 36, bold: true, valign: "middle" }, o));
// subtitle: plain lead-in + accent phrase (+ optional plain tail), as on every RM content slide
const subtitle = (s, plain, accent, tail, o) => T(s, [
  { text: plain, options: { fontFace: SANS } },
  { text: accent, options: { fontFace: SANS, bold: true, color: K.accent } },
  { text: tail || "", options: { fontFace: SANS } },
], Object.assign({ x: X0, y: 1.08, w: W, h: 0.45, fontSize: 17, valign: "middle" }, o));
const kicker = (s, text) => T(s, text, { x: X0, y: 0.35, w: W, h: 0.35, fontSize: 15, bold: true, color: K.accent });
const rule = (s, x, y, w, color, pt) => s.addShape(pres.shapes.LINE, { x, y, w, h: 0, line: { color: color || K.ink, width: pt || 1 } });
const vbar = (s, x, y, h) => s.addShape(pres.shapes.RECTANGLE, { x, y, w: 0.03, h, fill: { color: K.accent }, line: { color: K.accent, width: 0 } });
const bullets = (items, o) => items.map((t, i) => ({ text: t, options: Object.assign({ fontFace: SANS, bullet: { indent: 14 }, paraSpaceAfter: 8 }, i < items.length - 1 ? { breakLine: true } : {}, o || {}) }));
const note = (s, text, y) => T(s, text, { x: X0, y: y || 6.55, w: W - 2.2, h: 0.3, fontSize: 11, color: K.muted });
const callout = (s, lead, text, y, h) => {
  vbar(s, X0, y, h);
  T(s, [{ text: lead, options: { fontFace: SANS, bold: true, color: K.accent } }, { text, options: { fontFace: SANS } }],
    { x: X0 + 0.25, y, w: 11.7, h, fontSize: 15, valign: "middle" });
};
// table cell helpers: only horizontal rules, like the RM tables
const NONE = { type: "none" };
const hdr = (t, align) => ({ text: t, options: { bold: true, fontSize: 12, color: K.muted, align: align || "left", border: [NONE, NONE, { pt: 1, color: K.ink }, NONE] } });
const cell = (t, o) => ({ text: t, options: Object.assign({ border: [NONE, NONE, { pt: 0.75, color: K.rule }, NONE] }, o || {}) });
const table = (s, rows, o) => s.addTable(rows, Object.assign({ x: X0, w: W, fontFace: SANS, fontSize: 15, color: K.ink, valign: "middle", margin: [0, 0.08, 0, 0] }, o));
const R = (name, v, o) => [cell(name, Object.assign({ bold: true }, o))].concat(v.map((t) => cell(t, Object.assign({ align: "right" }, o))));

// ==================================================================================
// MAIN · 7 slides · ~5 minutes
// ==================================================================================

// ------------------------------------------------------------------ 1 Cover (~15 s)
let s = newSlide("[15 วินาที] แนะนำสมาชิกและหัวข้อ บอกว่าเลือกสาย Application ตัวเลขทุกตัวในเด็คนี้มาจากภาพสังเคราะห์");
T(s, "Progress ครั้งที่ 1  ·  G##  ·  [วันที่นัด]", { x: X0, y: 1.55, w: W, h: 0.4, fontSize: 15, bold: true, color: K.accent });
T(s, "การแบ่งส่วนวัตถุระดับ 4 มุมของรหัส DataMatrix ขนาดเล็กหลายรหัสในภาพเดียว เพื่ออ่านฉลากสไลด์พยาธิวิทยาอัตโนมัติ",
  { x: X0, y: 2.05, w: 11.6, h: 1.9, fontFace: SERIF, fontSize: 33, bold: true, lineSpacingMultiple: 1.05 });
T(s, "Corner-Level Instance Segmentation of Multiple Small DataMatrix Codes for Automated Reading of Pathology Slide Labels",
  { x: X0, y: 4.05, w: 11.4, h: 0.65, fontSize: 16, color: K.muted });
rule(s, X0, 5.2, W, K.rule, 0.75);
T(s, [
  { text: "นายอชิรวิทย์ ศรีชา  ·  นายธีรปรัชญ์ สาขาคำ", options: { fontFace: SANS, bold: true, breakLine: true } },
  { text: "อาจารย์ที่ปรึกษา ผศ.ดร.ไพรสันต์ ผดุงเวียง  ·  สาย Application", options: { fontFace: SANS, color: K.muted } },
], { x: X0, y: 5.35, w: W, h: 0.8, fontSize: 15, paraSpaceAfter: 4 });

// ------------------------------------------------------------------ 2 Update (~50 s)
s = newSlide("[50 วินาที] rerun YOLO11n และ Mask R-CNN วันที่ 27 พ.ย. บน RTX 5070 ข้อมูลสร้างซ้ำได้ตรงเดิมทุก bin ผลโมเดลต่างไม่เกิน 0.02 AP ข้อสรุปเดิมยังใช้ได้ เจอปัญหา requirements ไม่ล็อกเวอร์ชัน แก้แล้ว คำถาม 3 ข้อทางขวาจะถามอีกครั้งตอนท้าย");
title(s, "Update since last meeting");
subtitle(s, "Rerun ผล RM บนเครื่องปัจจุบันแล้ว ", "ได้ข้อสรุปเดิม", " และมี 3 เรื่องที่ขอให้อาจารย์ช่วยตัดสินใจ");
[
  ["ทำเสร็จแล้ว", true, ["Rerun YOLO11n + Mask R-CNN: AP ต่างจากเดิมไม่เกิน 0.02", "ล็อกเวอร์ชันแพ็กเกจลงรีโปแล้ว", "เลือกสาย Application"]],
  ["ติดปัญหา", false, ["ยังไม่มีภาพจริง (ฉลากมีเลขผู้ป่วย)", "AP50 ตันที่ 1.00 ใช้แยกโมเดลไม่ได้"]],
  ["ขอให้ช่วยตัดสินใจ", false, ["ล็อก metric ตามหน้า 4 ได้ไหม?", "ชุดทดสอบภาพจริงควรมีกี่ภาพ?", "เทียบ baseline ด้วยงบเวลาเท่ากัน หรือ epoch เท่ากัน?"]],
].forEach(([h, hot, items], i) => {
  const x = X0 + i * 4.1, w = 3.8;
  rule(s, x, 2.0, w, hot ? K.accent : K.ink, 1);
  T(s, h, { x, y: 2.12, w, h: 0.4, fontSize: 17, bold: true, color: hot ? K.accent : K.ink });
  T(s, bullets(items), { x, y: 2.7, w, h: 3.6, fontSize: 15 });
});

// ------------------------------------------------------------------ 3 Problem + gap (~45 s)
s = newSlide("[45 วินาที] ทวนปัญหาสั้น ๆ: ถ่าย 10 แผ่นในภาพเดียว รหัสเหลือราว 4 px ต่อ module ส่งทั้งภาพอ่านได้ 64% แล้วชี้ gap: จาก 9 งานที่ทบทวน ทุกงานได้มุมเป็นผลพลอยได้ ยังไม่มีงานไหนฝึกโมเดลให้ทำนาย 4 มุมของรหัสเล็กหลายอันโดยตรง (รายละเอียดอยู่ Appendix 4)");
title(s, "ปัญหาและช่องว่างงานวิจัย");
subtitle(s, "ถ่ายภาพเดียวต้องอ่านได้ครบ 10 แผ่น ", "แต่ยังไม่มีงานที่ทำนาย 4 มุมของรหัสเล็กหลายอันโดยตรง");
[["10", "แผ่นต่อภาพ บนแท่นถ่าย"], ["~4", "px ต่อ module"], ["64.1%", "อ่านได้ ถ้าส่งทั้งภาพให้ zxing-cpp"]].forEach(([n, l], i) => {
  const x = X0 + i * 2.55;
  rule(s, x, 2.0, 2.3, i === 2 ? K.accent : K.ink, 1);
  T(s, n, { x, y: 2.1, w: 2.3, h: 0.85, fontFace: SERIF, fontSize: 38, bold: true, color: i === 2 ? K.accent : K.ink, valign: "middle" });
  T(s, l, { x, y: 2.95, w: 2.3, h: 0.5, fontSize: 13, color: K.muted });
});
T(s, "Related Work 9 งาน 3 กลุ่ม", { x: X0, y: 3.75, w: 7.4, h: 0.35, fontSize: 13, bold: true, color: K.muted });
[["กรอบ", "ไม่แก้ความเอียง", "[1]–[3]"], ["Mask", "แปลงกลับเป็นกรอบ ไม่วัดการอ่าน", "[4]–[6]"], ["มุม / ขอบ", "หามุมด้วยเรขาคณิต 1 รหัสต่อภาพ", "[7]–[9]"]].forEach(([g, d, r], i) => {
  const y = 4.15 + i * 0.62;
  rule(s, X0, y, 7.4, K.rule, 0.75);
  T(s, [
    { text: g + "   ", options: { fontFace: SANS, bold: true } },
    { text: d + "  ", options: { fontFace: SANS } },
    { text: r, options: { fontFace: SANS, fontSize: 12, color: K.muted } },
  ], { x: X0, y: y + 0.1, w: 7.4, h: 0.45, fontSize: 15 });
});
rule(s, X0, 4.15 + 3 * 0.62, 7.4, K.rule, 0.75);
s.addImage({ path: IMG("03-code-zoom.png"), x: 8.45, y: 2.0, w: 4.2, h: 3.22 });
T(s, "รหัสในภาพรวม ขยายดู · ภาพสังเคราะห์", { x: 8.45, y: 5.3, w: 4.2, h: 0.3, fontSize: 10, color: K.muted });

// ------------------------------------------------------------------ 4 Data + metric (~45 s)
s = newSlide("[45 วินาที] ข้อมูลสังเคราะห์ 3,600 ภาพ seed 1234 rerun ได้ตรงเดิม split ล็อกแล้ว handheld ใช้ทดสอบเท่านั้น จากนั้นเสนอ metric ที่จะล็อก: AP ใช้แยกโมเดลไม่ได้เพราะตันแล้ว จึงใช้ read rate เป็นหลัก corner error เป็นรอง และอ่านผิดต้องเป็น 0 ขออาจารย์ยืนยัน");
title(s, "ข้อมูล การแบ่งชุด และตัวชี้วัด");
subtitle(s, "3,600 ภาพ 19,506 รหัส ล็อก dataset และ split แล้ว ", "เสนอให้ล็อก metric ตามนี้");
const BAR = 7.6;
let px = X0;
[["train", 2100, K.accent], ["val", 450, K.dark], ["test", 450, K.faint], ["handheld test", 600, null]].forEach(([lab, n, col]) => {
  const w = BAR * n / 3600;
  s.addShape(pres.shapes.RECTANGLE, { x: px, y: 2.0, w: w - 0.04, h: 0.7, fill: { color: col || K.paper }, line: { color: col || K.faint, width: col ? 0 : 1 } });
  T(s, [
    { text: n.toLocaleString("en-US"), options: { fontFace: SANS, bold: true, breakLine: true } },
    { text: lab, options: { fontFace: SANS, fontSize: 11 } },
  ], { x: px + 0.08, y: 2.0, w: w - 0.12, h: 0.7, fontSize: 14, color: col ? "FFFFFF" : K.ink, valign: "middle" });
  px += w;
});
[
  ["Metric หลัก", "อัตราอ่านได้ (read rate) วิธีผสม ช่วง 8MP และ 12MP", true],
  ["Metric รอง", "ความคลาดของมุม (corner error, median px)", false],
  ["เงื่อนไข", "อ่านผิด (wrong read) ต้องเป็น 0", false],
].forEach(([k, v, hot], i) => {
  const y = 3.05 + i * 0.75;
  rule(s, X0, y, BAR, K.rule, 0.75);
  T(s, k, { x: X0, y: y + 0.14, w: 1.7, h: 0.5, fontSize: 15, bold: true, color: hot ? K.accent : K.ink });
  T(s, v, { x: X0 + 1.8, y: y + 0.14, w: BAR - 1.8, h: 0.5, fontSize: 15 });
});
rule(s, X0, 3.05 + 3 * 0.75, BAR, K.rule, 0.75);
T(s, "ไม่ใช้ AP เป็นตัวหลัก เพราะ rig AP50 ≈ 1.00 ทุกโมเดล", { x: X0, y: 5.45, w: BAR, h: 0.35, fontSize: 13, color: K.muted });
s.addImage({ path: IMG("06-cad.png"), x: 9.1, y: 1.95, w: 3.56, h: 4.4 });
T(s, "แบบ CAD ของแท่นถ่ายภาพ 380×150 มม.", { x: 9.1, y: 6.4, w: 3.56, h: 0.3, fontSize: 10, color: K.muted });

// ------------------------------------------------------------------ 5 RM result = the gap (~50 s)
s = newSlide("[50 วินาที] นี่คือหลักฐานหลัก: หารหัสเจอเกือบ 100% แต่ถ้าดัดภาพ handheld ด้วยมุมที่โมเดลให้ อ่านได้ราว 20% ขณะที่มุมจริงอ่านได้ 80% สาเหตุคือมุมคลาดหลาย px และภาพถูกย่อราว 2.5 เท่า rerun ได้ผลเดิม (ตารางเต็ม Appendix 2)");
title(s, "ผลจากวิชา RM");
subtitle(s, "หารหัสเจอเกือบครบ ", "แต่มุมจากโมเดลทำให้ดัดภาพอ่านได้ ~20% ส่วนมุมจริงอ่านได้ 80%");
T(s, "อ่านได้ด้วยการดัดภาพจาก 4 มุมอย่างเดียว (handheld, 3.5–4.0 px/module, 267 รหัส)", { x: X0, y: 1.95, w: 8.2, h: 0.35, fontSize: 13, bold: true });
const BX = X0 + 2.2, BW = 5.6;
[["RF-DETR", 10.9], ["Mask R-CNN", 19.9], ["YOLO11n", 21.7], ["YOLO26n", 22.8], ["Oracle (มุมจริง)", 80.1]].forEach(([lab, v], i) => {
  const y = 2.5 + i * 0.72, hot = i === 4;
  T(s, lab, { x: X0, y, w: 2.1, h: 0.45, fontSize: 14, bold: hot, color: hot ? K.accent : K.ink, valign: "middle" });
  s.addShape(pres.shapes.RECTANGLE, { x: BX, y: y + 0.07, w: BW * v / 100, h: 0.32, fill: { color: hot ? K.accent : K.faint }, line: { color: hot ? K.accent : K.faint, width: 0 } });
  T(s, v.toFixed(1) + "%", { x: BX + BW * v / 100 + 0.1, y, w: 1.0, h: 0.45, fontSize: 14, bold: true, color: hot ? K.accent : K.dark, valign: "middle" });
});
rule(s, BX, 6.15, BW, K.rule, 0.75);
[["0", 0], ["50", 50], ["100%", 100]].forEach(([t, v]) => T(s, t, { x: BX + BW * v / 100 - 0.3, y: 6.2, w: 0.6, h: 0.25, fontSize: 10, color: K.muted, align: "center" }));
[
  ["มุมคลาดหลายพิกเซล", "rig 1.5–2.9 px เทียบ oracle 0.38 px"],
  ["ภาพถูกย่อก่อนเข้าโมเดล", "3264 → 1280 px ราว 2.5 เท่า"],
  ["Rerun ได้ผลเดิม", "YOLO11n 19.9% · Mask R-CNN 25.1%"],
].forEach(([h, d], i) => {
  const x = 9.35, y = 1.95 + i * 1.25;
  rule(s, x, y, XR - x, i === 0 ? K.ink : K.rule, i === 0 ? 1 : 0.75);
  T(s, h, { x, y: y + 0.12, w: XR - x, h: 0.4, fontSize: 15, bold: true, color: K.accent });
  T(s, d, { x, y: y + 0.52, w: XR - x, h: 0.6, fontSize: 13 });
});

// ------------------------------------------------------------------ 6 Hypothesis (~45 s)
s = newSlide("[45 วินาที] ถ้าปัญหาคือมุม เราจะทำนายมุมโดยตรง V1 ต่อยอดจาก YOLO ทำง่าย V2 ใช้ความละเอียดเต็มน่าจะแม่นกว่าแต่ช้ากว่า เกณฑ์สำเร็จเป็นค่าที่เสนอ เทียบกับ baseline 3 ตัวภายใต้งบเวลาเท่ากัน (Appendix 3)");
title(s, "สมมติฐานของโมเดลใหม่");
subtitle(s, "ถ้าทำนาย 4 มุมโดยตรงแทนการแปลงจาก mask ", "การดัดภาพจะอ่านได้ใกล้ oracle", " โดยไม่เพิ่มการอ่านผิด");
[
  ["ตอนนี้ (RM)", "mask → approxPolyDP → มุม", ["มุมเป็นผลพลอยได้ ไม่ได้ถูกฝึกโดยตรง", "ประมวลบนภาพที่ย่อเหลือ 1280 px"]],
  ["ที่เสนอ", "ทำนายมุมโดยตรง", ["V1 · Keypoint head: detector เดียวทำนาย 4 มุม (เช่น YOLO-pose 4 จุด)", "V2 · Two-stage refine: หากรอบ แล้วโมเดลเล็กปรับมุมบน crop ความละเอียดเต็ม"]],
].forEach(([k, h, items], i) => {
  const x = X0 + i * 6.15, w = 5.85;
  rule(s, x, 2.0, w, i ? K.accent : K.ink, 1);
  T(s, k, { x, y: 2.1, w, h: 0.35, fontSize: 13, bold: true, color: i ? K.accent : K.muted });
  T(s, h, { x, y: 2.45, w, h: 0.5, fontFace: SERIF, fontSize: 22, bold: true });
  T(s, bullets(items), { x, y: 3.1, w, h: 1.7, fontSize: 15, color: i ? K.ink : K.muted });
});
callout(s, "เกณฑ์สำเร็จที่เสนอ: ", "มุมคลาด rig < 1.0 px · ดัดภาพ handheld 8MP ≥ 50% (ตอนนี้ ~20%) · อ่านผิด = 0", 5.0, 0.7);
note(s, "Baseline: YOLO11n-seg · Mask R-CNN · RF-DETR-Seg Nano (เทรน 60 นาทีเท่ากัน) · รายละเอียด Appendix 3", 6.0);

// ------------------------------------------------------------------ 7 Next steps (~40 s)
s = newSlide("[40 วินาที] สรุปสามข้อ บอกงานก่อนครั้งที่ 2 แล้วเปิดให้อาจารย์ตอบ 3 คำถามจากหน้า Update");
title(s, "Next steps");
subtitle(s, "สรุป: ", "มุมคือคอขวด", " ต่อไปออกแบบ V1/V2 ให้พร้อมในครั้งที่ 2");
["Detection ไม่ใช่ปัญหา (เจอเกือบ 100%)", "มุมจาก mask ทำให้ดัดภาพ handheld พัง", "ทำนายมุมโดยตรง = โมเดลใหม่"].forEach((t, i) => {
  const y = 2.0 + i * 0.95;
  T(s, String(i + 1), { x: X0, y, w: 0.45, h: 0.55, fontFace: SERIF, fontSize: 26, bold: true, color: K.accent });
  T(s, t, { x: X0 + 0.5, y: y + 0.08, w: 5.2, h: 0.5, fontSize: 17, bold: true });
  if (i < 2) rule(s, X0, y + 0.8, 5.7, K.rule, 0.75);
});
rule(s, 6.82, 2.0, XR - 6.82, K.ink, 1);
T(s, "งานก่อนครั้งที่ 2", { x: 6.82, y: 2.12, w: 5.8, h: 0.4, fontSize: 17, bold: true });
T(s, bullets([
  "Experiment Log (ผล RM + rerun เป็นแถวแรก)",
  "ค้น Related Work ด้าน corner / keypoint",
  "Architecture ของ V1 และ V2 + pipeline บนข้อมูลชุดย่อย",
  "Application: ผู้ใช้, use case และ sketch หน้าจอ",
]), { x: 6.82, y: 2.7, w: 5.8, h: 3.0, fontSize: 15 });

// ==================================================================================
// APPENDIX · for questions
// ==================================================================================

// ------------------------------------------------------------------ A1 Pipeline
s = newSlide("ใช้เมื่อถูกถามว่าระบบเดิมทำงานอย่างไร", true);
kicker(s, "Appendix 1");
title(s, "ภาพรวมระบบเดิม", { y: 0.68, h: 0.75, fontSize: 30 });
subtitle(s, "หาพื้นที่ของรหัสทุกอัน แล้วดัดภาพจาก 4 มุม ", "ขั้นหา 4 มุมจาก mask คือคอขวด", "", { y: 1.4 });
[["ภาพสไลด์ 10 แผ่น", "ถ่ายจากแท่น ภาพเดียว"], ["Segmentation", "instance mask ของรหัสแต่ละอัน"],
 ["หา 4 มุม", "จากขอบของ mask"], ["ดัดภาพ", "ให้เป็นสี่เหลี่ยมจัตุรัส"], ["zxing-cpp", "ได้ข้อความในรหัส"]].forEach(([h, d], i) => {
  const x = X0 + i * 2.45, w = 2.2, hot = i === 2;
  rule(s, x, 2.1, w, hot ? K.accent : K.ink, 1);
  T(s, h, { x, y: 2.2, w, h: 0.4, fontSize: 15, bold: true, color: hot ? K.accent : K.ink });
  T(s, d, { x, y: 2.6, w, h: 0.55, fontSize: 13 });
  if (i < 4) T(s, "→", { x: x + w, y: 2.22, w: 0.25, h: 0.35, fontSize: 15, color: K.faint, align: "center" });
});
vbar(s, X0 + 3 * 2.45, 3.25, 0.5);
T(s, "ถ้าดัดภาพแล้วอ่านไม่ได้ ตัดตามกรอบ (ขยายขอบ 25%) แล้วส่งให้ zxing-cpp อีกครั้ง", { x: X0 + 3 * 2.45 + 0.12, y: 3.25, w: 4.6, h: 0.5, fontSize: 12, color: K.muted, valign: "middle" });
s.addImage({ path: IMG("07-read-strip.png"), x: X0, y: 4.0, w: W, h: W * 234 / 1520 });
T(s, "ผลการอ่าน สีเขียวคืออ่านได้ · ภาพสังเคราะห์", { x: X0, y: 4.0 + W * 234 / 1520 + 0.08, w: W, h: 0.3, fontSize: 10, color: K.muted });

// ------------------------------------------------------------------ A2 Full results
s = newSlide("ใช้เมื่อถูกถามตัวเลขเต็มของ 4 โมเดล", true);
kicker(s, "Appendix 2");
title(s, "ผลเต็มจากวิชา RM", { y: 0.68, h: 0.75, fontSize: 30 });
subtitle(s, "AP ตันแล้ว ", "แต่การดัดภาพ handheld ยังห่าง oracle มาก", " (ภาพสังเคราะห์, เทรน 60 นาทีเท่ากัน)", { y: 1.4 });
table(s, [
  [hdr("Model"), hdr("rig AP50:95", "right"), hdr("handheld AP50:95", "right"), hdr("มุมคลาด (px)", "right"), hdr("วิธีผสม 8MP", "right"), hdr("ดัดภาพ handheld 8MP", "right")],
  R("Mask R-CNN", ["0.846", "0.790", "2.14", "96.7%", "19.9%"]),
  R("YOLO11n", ["0.918", "0.700", "1.54", "95.7%", "21.7%"]),
  R("YOLO26n", ["0.919", "0.688", "1.48", "95.7%", "22.8%"]),
  R("RF-DETR", ["0.910", "0.874", "2.91", "89.0%", "10.9%"]),
  R("Oracle (มุมจริง)", ["–", "–", "0.38", "96.7%", "80.1%"], { color: K.accent }),
], { y: 2.1, colW: [2.8, 1.75, 1.95, 1.75, 1.75, 2.0], rowH: [0.45, 0.6, 0.6, 0.6, 0.6, 0.6] });
note(s, "มุมคลาด = median บน rig · วิธีผสม = ดัดก่อน ถ้าอ่านไม่ได้ตัดตามกรอบ (rig) · rig AP50 ≈ 1.00 ทุกโมเดล");

// ------------------------------------------------------------------ A3 Baselines
s = newSlide("ใช้เมื่อถูกถามเรื่องความเป็นธรรมของ baseline: งบเวลาเท่ากันทำให้ RF-DETR ได้แค่ 2 epoch จึงรายงานรุ่น 16 epoch คู่กัน", true);
kicker(s, "Appendix 3");
title(s, "Baseline และความเป็นธรรมในการเทียบ", { y: 0.68, h: 0.75, fontSize: 30 });
subtitle(s, "เลือก 3 ตัวที่ ", "ต่างกันทั้งสถาปัตยกรรมและ license", " เทียบภายใต้เงื่อนไขเดียวกัน", { y: 1.4 });
table(s, [
  [hdr("Baseline"), hdr("เหตุผลที่เลือก"), hdr("Params", "right"), hdr("GPU ms", "right"), hdr("License", "right")],
  [cell("YOLO11n-seg", { bold: true }), cell("มุมคลาดต่ำ และเร็ว · ตระกูล YOLO ใช้ใน [1]–[3], [8], [9]"), cell("2.9 M", { align: "right" }), cell("8", { align: "right" }), cell("AGPL-3.0", { align: "right" })],
  [cell("Mask R-CNN R50-FPN", { bold: true }), cell("Two-stage · ตัวเทียบใน [5] และฐานของ [6]"), cell("43.9 M", { align: "right" }), cell("53", { align: "right" }), cell("BSD-3", { align: "right" })],
  [cell("RF-DETR-Seg Nano", { bold: true }), cell("Transformer · handheld AP สูงสุด"), cell("37.3 M", { align: "right" }), cell("277", { align: "right" }), cell("Apache-2.0", { align: "right" })],
], { y: 2.1, colW: [2.8, 5.0, 1.3, 1.2, 1.7], rowH: [0.45, 0.6, 0.6, 0.6] });
[["เงื่อนไขเท่ากัน", "split เดียวกัน · ภาพ 1280 px · เทรน 60 นาที · seed 0"], ["ข้อระวัง", "RF-DETR ได้แค่ 2 epoch ในงบเวลา จึงรายงานคู่กับรุ่นเทรน 16 epoch"]].forEach(([k, v], i) => {
  const x = X0 + i * 6.15, w = 5.85;
  rule(s, x, 4.75, w, i ? K.accent : K.ink, 1);
  T(s, k, { x, y: 4.87, w, h: 0.4, fontSize: 15, bold: true, color: i ? K.accent : K.ink });
  T(s, v, { x, y: 5.3, w, h: 0.7, fontSize: 15 });
});
note(s, "GPU ms = เฉพาะโมเดล ต่อภาพ บน RTX 5070 · YOLO26n ผลใกล้ YOLO11n จึงไม่นับเป็น baseline แยก");

// ------------------------------------------------------------------ A4 Related work table
s = newSlide("ใช้เมื่อถูกถามรายละเอียด Related Work และ Gap", true);
kicker(s, "Appendix 4 · Related Work 9 งาน");
title(s, "ตารางเปรียบเทียบงานที่เกี่ยวข้อง", { y: 0.68, h: 0.75, fontSize: 30 });
const yes = (t) => cell(t, { align: "center" });
table(s, [
  [hdr("กลุ่ม"), hdr("งาน"), hdr("วิธีหาตำแหน่ง"), hdr("DataMatrix", "center"), hdr("หลายรหัส/ภาพ", "center"), hdr("วัดการอ่าน", "center")],
  [cell("กรอบ", { bold: true }), cell("[1] [2] [3]"), cell("YOLO ตีกรอบ แล้วตัดภาพ"), yes("[1]"), yes("[1]"), yes("[3]")],
  [cell("Mask", { bold: true }), cell("[4] [5] [6]"), cell("segmentation แล้วแปลงกลับเป็นกรอบ"), yes("[4] [5]"), yes("[5] [6]"), yes("–")],
  [cell("มุม / ขอบ", { bold: true }), cell("[7] [8] [9]"), cell("หาขอบ / มุมด้วยเรขาคณิต แล้วดัดภาพ"), yes("[7] [8]"), yes("–"), yes("✓")],
  [cell("งานของเรา", { bold: true, color: K.accent }), cell("โมเดลใหม่", { color: K.accent }), cell("ทำนาย 4 มุมโดยตรงด้วยโมเดล", { color: K.accent }), yes("✓"), yes("✓"), yes("✓")],
], { y: 1.65, colW: [1.7, 1.5, 4.4, 1.5, 1.5, 1.4], rowH: [0.45, 0.62, 0.62, 0.62, 0.62] });
callout(s, "Gap: ", "ใน 9 งาน ยังไม่มีงานที่ทำนาย 4 มุมของรหัสเล็กหลายอันในภาพเดียวโดยตรง แล้ววัดผลที่การอ่าน", 5.0, 0.7);
note(s, "สรุปจากสไลด์ RM หน้า 8–11 · ยังต้องค้นงานด้าน keypoint / corner regression เพิ่มก่อนครั้งที่ 2", 6.0);

// ------------------------------------------------------------------ A5 References
s = newSlide("รายการอ้างอิงของ Related Work 9 งานจากวิชา RM", true);
kicker(s, "Appendix 5");
title(s, "เอกสารอ้างอิง", { y: 0.68, h: 0.75, fontSize: 30 });
[
  "Ershova, D. M. et al. YOLO-Barcode: towards universal real-time barcode detection on mobile devices. Computer Optics 48(4), 2024. doi:10.18287/2412-6179-CO-1424",
  "Pandya, K. et al. Barcode and QR Code Object Detection: An Experimental Study on YOLOv8 Models. IEEE INNOCOMP 2024, pp. 740–746. doi:10.1109/INNOCOMP63224.2024.00127",
  "Alsulami, F. & Jhanjhi, N. Z. Deep learning framework for barcode localization and decoding using simulated UAV imagery. Scientific Reports 16:399, 2026. doi:10.1038/s41598-025-29720-w",
  "Zharkov, A. & Zagaynov, I. Universal Barcode Detector via Semantic Segmentation. ICDAR 2019. arXiv:1906.06281",
  "Quenum, J., Wang, K. & Zakhor, A. Fast, Accurate Barcode Detection in Ultra High-Resolution Images. IEEE ICIP 2021, pp. 1019–1023. arXiv:2102.06868",
  "Yuan, B. et al. MU R-CNN: A Two-Dimensional Code Instance Segmentation Network Based on Deep Learning. Future Internet 11(9):197, 2019. doi:10.3390/fi11090197",
  "Rybakova, E. O., Limonova, E. E. & Bezmaternykh, P. V. Improving Data Matrix mobile recognition via fast Hough transform and adaptive grid extractors. Computer Optics 49(6):1182–1190, 2025. doi:10.18287/COJ1804",
  "Liu, Y. et al. A Data Matrix Code Recognition Method Based on L-Shaped Dashed Edge Localization Using Central Prior. Sensors 24(13):4042, 2024. doi:10.3390/s24134042",
  "Corpuz, D. J. et al. QR Code Detection with Perspective Correction and Decoding in Real-World Conditions Using Deep Learning and Enhanced Image Processing. VISAPP 2025, pp. 685–690.",
].forEach((r, i) => {
  const y = 1.6 + i * 0.52;
  T(s, `[${i + 1}]`, { x: X0, y, w: 0.5, h: 0.48, fontSize: 11, color: K.muted });
  T(s, r, { x: X0 + 0.55, y, w: W - 0.55, h: 0.48, fontSize: 11 });
});
T(s, "งานประกอบ: He et al. 2017 (Mask R-CNN) · Khanam & Hussain 2024 (YOLO11) · Sapkota et al. 2025 (YOLO26) · Robinson et al. 2026 (RF-DETR) · zxing-cpp · github.com/achirawits/slideqr-seg",
  { x: X0, y: 6.35, w: W - 2.2, h: 0.45, fontSize: 10, color: K.muted });

// ------------------------------------------------------------------ A6 Rerun
s = newSlide("หลักฐาน reproducibility: ข้อมูลตรงเดิมทุก bin ผลโมเดลต่างไม่เกิน 0.02 AP ต้นเหตุที่เกือบรันไม่ตรงคือเวอร์ชันแพ็กเกจ แก้แล้วด้วย requirements-lock.txt", true);
kicker(s, "Appendix 6");
title(s, "Rerun เทียบผลเดิม", { y: 0.68, h: 0.75, fontSize: 30 });
subtitle(s, "ข้อมูลออกมาตรงเดิมทุก bin ", "ผลโมเดลขยับไม่เกิน 0.02 AP", " (27 พ.ย. 2026)", { y: 1.4 });
const RR = (name, v, faded) => R(name, v, faded ? { color: K.muted } : {});
table(s, [
  [hdr("Model · รอบ"), hdr("rig AP50:95", "right"), hdr("handheld AP50:95", "right"), hdr("มุมคลาด (px)", "right"), hdr("วิธีผสม 8MP", "right"), hdr("ดัดภาพ handheld 8MP", "right")],
  RR("YOLO11n · RM", ["0.918", "0.700", "1.54", "95.7%", "21.7%"], true),
  RR("YOLO11n · rerun", ["0.915", "0.686", "1.54", "96.7%", "19.9%"]),
  RR("Mask R-CNN · RM", ["0.846", "0.790", "2.14", "96.7%", "19.9%"], true),
  RR("Mask R-CNN · rerun", ["0.859", "0.806", "1.98", "96.7%", "25.1%"]),
], { y: 2.1, colW: [2.8, 1.75, 1.95, 1.75, 1.75, 2.0], rowH: [0.45, 0.6, 0.6, 0.6, 0.6] });
callout(s, "", "requirements เดิมไม่ล็อกเวอร์ชัน pip ดึงรุ่นใหม่กว่า README 5 ตัว จึงล็อกตาม README ก่อนรัน แล้วเพิ่ม requirements-lock.txt ลงรีโป", 5.3, 0.75);
note(s, "docs/results_rerun_2026-11-27.md · RTX 5070 · WSL2 Ubuntu 24.04");

// ------------------------------------------------------------------ A7 Risks
s = newSlide("ตอบเรื่อง GPU ภาพจริง และ license ถ้าถูกถาม", true);
kicker(s, "Appendix 7");
title(s, "ความเสี่ยงและทรัพยากร", { y: 0.68, h: 0.75, fontSize: 30 });
rule(s, X0, 1.6, W, K.ink, 1);
[
  ["GPU", "RTX 5070 12 GB · RF-DETR ต้องใช้ batch 1 × gradient accumulation 8 · YOLO เทรน 60 นาทีพอ"],
  ["ข้อมูลจริง", "ฉลากมีเลขผู้ป่วย: เก็บภาพในแล็บตาม PDPA เก็บในเครื่องเท่านั้น ห้าม commit"],
  ["License", "YOLO เป็น AGPL-3.0: ถ้าแจกจ่ายระบบต้องเปิดซอร์ส หรือเปลี่ยนไปใช้ Mask R-CNN (BSD)"],
  ["Reproducibility", "เทรนใน WSL2 · requirements-lock.txt · สร้างข้อมูลจาก seed เดิม"],
].forEach(([k, v], i) => {
  const y = 1.72 + i * 0.95;
  T(s, k, { x: X0, y: y + 0.1, w: 2.4, h: 0.5, fontSize: 17, bold: true, color: i === 1 ? K.accent : K.ink });
  T(s, v, { x: X0 + 2.6, y: y + 0.12, w: W - 2.6, h: 0.6, fontSize: 15 });
  rule(s, X0, y + 0.85, W, K.rule, 0.75);
});
note(s, "ทรัพยากร: RTX 5070 (VRAM 12 GB) · RAM 32 GB · เครื่องเดียว");

if (mainNo !== MAIN || appxNo !== APPX) throw new Error(`slide count ${mainNo}+${appxNo} != ${MAIN}+${APPX}`);
pres.writeFile({ fileName: OUT }).then(() => console.log("wrote " + OUT));
