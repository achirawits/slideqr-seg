// SlideQR Archive — clickable prototype. All data is fictional and lives in localStorage.
"use strict";

const KEY = "slideqr-archive-v1";
const DAY = 864e5;
const today = () => new Date(new Date().toDateString());
const iso = (d) => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const thDate = (s) => new Date(s).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit" });
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const norm = (s) => s.trim().toUpperCase();
const TYPE = { slide: "สไลด์", block: "บล็อก" };

// ------------------------------------------------------------------ data

function seed() {
  let r = 7; // deterministic demo data
  const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  const boxes = {};
  for (let i = 1; i <= 24; i++) {
    const no = String(i).padStart(3, "0");
    const type = i <= 14 ? "slide" : "block";
    boxes[no] = { no, type, shelf: `${"ABCD"[Math.floor((i - 1) / 6)]}-${((i - 1) % 6) + 1}`, cap: type === "slide" ? 100 : 40 };
  }
  const items = {};
  const add = (id, type, box, daysAgo) => {
    items[id] = { id, type, box, status: "in", loan: null, log: [{ t: iso(new Date(today() - daysAgo * DAY)), a: "รับเข้า", d: `กล่อง ${box}`, src: "โมเดล" }] };
  };
  let n = 120;
  for (const b of Object.values(boxes)) {
    const fill = Math.floor(b.cap * (b.no === "014" || b.no === "024" ? 0.25 : 0.55 + rnd() * 0.4));
    for (let k = 0; k < Math.min(fill, b.type === "slide" ? 26 : 12); k++) {
      n += 1 + Math.floor(rnd() * 3);
      const c = `68-${String(n).padStart(4, "0")}`;
      if (b.type === "slide") add(`S${c}-A${1 + (k % 3)}`, "slide", b.no, 20 + Math.floor(rnd() * 200));
      else add(`B${c}-${"ABC"[k % 3]}`, "block", b.no, 20 + Math.floor(rnd() * 200));
    }
  }
  const people = [["นพ. ตัวอย่าง หนึ่ง", "อายุรกรรม"], ["พญ. ตัวอย่าง สอง", "พยาธิวิทยา"], ["นพ. ตัวอย่าง สาม", "โรงพยาบาลภายนอก"]];
  const ids = Object.keys(items);
  [[3, 0, -5], [11, 1, 4], [40, 2, 9], [57, 0, -2], [90, 1, 12]].forEach(([i, p, dueIn]) => {
    const it = items[ids[i]];
    const out = new Date(today() - (14 - dueIn) * DAY);
    it.status = "out";
    it.loan = { name: people[p][0], dept: people[p][1], reason: "ส่องทบทวน", out: iso(out), due: iso(new Date(today().getTime() + dueIn * DAY)) };
    it.log.push({ t: it.loan.out, a: "ยืม", d: `${it.loan.name} · ${it.loan.dept}`, src: "สแกน" });
  });
  return { boxes, items, returnedToday: [] };
}

let db;
try { db = JSON.parse(localStorage.getItem(KEY)); } catch { db = null; }
if (!db || !db.items) db = seed();
// storage can be blocked (sandboxed frame, private mode): keep working in memory
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {} };

const boxCount = (no) => Object.values(db.items).filter((i) => i.box === no).length; // out items keep their slot
const isOverdue = (it) => it.status === "out" && new Date(it.loan.due) < today();
const daysLate = (it) => Math.round((today() - new Date(it.loan.due)) / DAY);

// ------------------------------------------------------------------ ui helpers

function toast(msg, bad = false) {
  const el = document.createElement("div");
  el.className = `toast${bad ? " toast--bad" : ""}`;
  el.innerHTML = `<span class="toast__dot"></span><span>${esc(msg)}</span>`;
  const host = $("#toasts");
  while (host.children.length >= 2) host.firstChild.remove(); // never let toasts pile up over the page
  host.append(el);
  setTimeout(() => el.remove(), 3200);
}

const loc = (it) => {
  const b = db.boxes[it.box];
  return `<span class="loc${it.status === "out" ? " loc--out" : ""}"><small>กล่อง</small><b>${esc(it.box)}</b><small>ชั้น ${esc(b.shelf)}</small></span>`;
};

function statusPill(it) {
  if (it.status === "in") return `<span class="pill pill--ok">อยู่ในคลัง</span>`;
  if (isOverdue(it)) return `<span class="pill pill--bad">เกินกำหนด ${daysLate(it)} วัน</span>`;
  return `<span class="pill pill--warn">ถูกยืม · คืน ${thDate(it.loan.due)}</span>`;
}

function segmented(group, onChange) {
  group.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    $$("button", group).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    onChange && onChange(b);
  });
}
const pressed = (group) => $('button[aria-pressed="true"]', group);
// focus the ID field for a USB/Bluetooth scanner, but not on touch screens: there it pops the keyboard over the photo
const deskFocus = (s) => matchMedia("(pointer: fine)").matches && $(s).focus({ preventScroll: true });

// ------------------------------------------------------------------ router

const PAGES = ["intake", "search", "borrow", "return"];
function route() {
  const page = PAGES.includes(location.hash.slice(1)) ? location.hash.slice(1) : "search";
  PAGES.forEach((p) => ($(`#page-${p}`).hidden = p !== page));
  $$(".nav__link").forEach((a) => a.dataset.page === page ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  ({ intake: renderIntake, search: renderSearch, borrow: renderBorrow, return: renderReturn })[page]();
  const focus = { intake: "#intake-id", search: "#q", borrow: "#borrow-id", return: "#return-id" }[page];
  setTimeout(() => deskFocus(focus), 0);
  window.scrollTo({ top: 0 });
}
window.addEventListener("hashchange", route);
// two taps instead of confirm(): dialogs are blocked when the page runs in a sandboxed frame
let armed = 0;
$("#reset").addEventListener("click", (e) => {
  if (Date.now() - armed > 3000) { armed = Date.now(); e.target.textContent = "กดอีกครั้งเพื่อรีเซ็ต"; setTimeout(() => (e.target.textContent = "รีเซ็ตข้อมูล"), 3000); return; }
  armed = 0; e.target.textContent = "รีเซ็ตข้อมูล";
  db = seed(); save(); tray = []; basket = []; bshot = []; viaPhoto.clear(); route(); toast("รีเซ็ตข้อมูลตัวอย่างแล้ว");
});

// ------------------------------------------------------------------ intake

let tray = []; // {id, slot, src, pos}; id null = unreadable, slot -1 = set aside after a save
let trayKind = "slide";
let target = null; // the unreadable item the ID field fills next
const cols = () => (trayKind === "slide" ? 5 : 6); // slide frame: 10 slides, 2 rows of 5
const posOf = (k) => `แถว ${Math.floor(k / cols()) + 1} ช่อง ${(k % cols()) + 1}`;
const where = (t) => (t.slot < 0 ? `พักไว้จากถาดก่อน · ${t.pos}` : t.pos);
const parked = () => tray.filter((t) => !t.id).map((t) => ({ ...t, slot: -1 }));
const gaps = () => tray.filter((t) => !t.id);
const nextGap = () => (gaps().includes(target) ? target : gaps()[0]);

segmented($('#page-intake .segmented'), (b) => {
  if (tray.some((t) => !t.id)) { // never drop an item still waiting for its ID
    $$("button", b.parentNode).forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.kind === trayKind)));
    toast("ใส่ ID ชิ้นที่รอไว้ก่อน หรือกด ✕ เอาออก แล้วค่อยเปลี่ยนชนิดถาด", true);
    return;
  }
  trayKind = b.dataset.kind; tray = []; renderIntake();
});

// camera frame shared by intake, borrow and return: green = read, orange + number = unreadable
// (numbered like the list), red = read but cannot be used here (t.err says why)
function frameSlots(items, slots, unread, focus) {
  const bySlot = Object.fromEntries(items.map((t) => [t.slot, t]));
  return Array.from({ length: slots }, (_, i) => {
    const t = bySlot[i];
    const no = t && !t.id ? unread.indexOf(t) + 1 : 0;
    const cls = !t ? "" : ` slot--on ${t.err ? "slot--err" : t.id ? "slot--ok" : "slot--bad"}`;
    return `<span class="slot${cls}${t && t === focus ? " slot--focus" : ""}" title="${t ? esc(t.err ? `${t.id} · ${t.err}` : t.id || `อ่านไม่ออก ${no} · ${t.pos}`) : ""}">${no ? `<b class="slot__no">${no}</b>` : ""}</span>`;
  }).join("");
}
const framePos = (k) => `แถว ${Math.floor(k / 5) + 1} ช่อง ${(k % 5) + 1}`;

function nextCase() {
  const nums = Object.keys(db.items).map((id) => +id.slice(4, 8));
  return Math.max(...nums) + 1;
}

$("#snap").addEventListener("click", () => {
  // the camera frame holds 1-10 slides
  const n = trayKind === "slide" ? 1 + Math.floor(Math.random() * 10) : 6 + Math.floor(Math.random() * 6);
  let c = nextCase();
  // 0-2 unreadable codes, like smudged labels
  const bad = new Set(Array.from({ length: Math.floor(Math.random() * 3) }, () => Math.floor(Math.random() * n)));
  tray = tray.filter((t) => !t.id && t.slot < 0); // a retake replaces this photo; only items parked by a save carry over
  target = null;
  for (let k = 0; k < n; k++) {
    const id = trayKind === "slide" ? `S68-${String(c).padStart(4, "0")}-A${1 + (k % 2)}` : `B68-${String(c).padStart(4, "0")}-${"AB"[k % 2]}`;
    if (k % 2) c++;
    tray.push({ id: bad.has(k) ? null : id, slot: k, pos: posOf(k) });
  }
  renderIntake();
  deskFocus("#intake-id");
  toast(`โมเดลอ่านได้ ${n - bad.size} จาก ${n} ชิ้น${bad.size ? ` · ${bad.size} ชิ้นอ่านไม่ออก` : " ครบทุกชิ้น"}`);
});

$("#intake-add").addEventListener("submit", (e) => {
  e.preventDefault();
  const id = norm($("#intake-id").value);
  if (!id) return;
  if (db.items[id] || tray.some((t) => t.id === id)) { toast(`${id} มีอยู่แล้ว`, true); return; }
  const gap = nextGap();
  target = null;
  if (gap) Object.assign(gap, { id, src: "พิมพ์/สแกนเอง" });
  else tray.push({ id, slot: Math.max(-1, ...tray.map((t) => t.slot)) + 1, src: "พิมพ์/สแกนเอง" });
  $("#intake-id").value = "";
  renderIntake();
});

$("#tray-list").addEventListener("click", (e) => {
  const b = e.target.closest("[data-del]");
  if (b) { tray.splice(+b.dataset.del, 1); renderIntake(); return; }
  const pick = e.target.closest("[data-gap]"); // tap an unreadable row to choose which one to fill
  if (pick) { target = tray[+pick.dataset.gap]; renderIntake(); $("#intake-id").focus(); } // the user chose to type: open the keyboard
});

$("#intake-box").addEventListener("change", renderBoxHint);

function renderBoxHint() {
  const no = $("#intake-box").value;
  if (!no) return;
  const b = db.boxes[no];
  const ready = tray.filter((t) => t.id).length;
  const used = boxCount(no);
  $("#box-fill").style.width = `${Math.min(100, ((used + ready) / b.cap) * 100)}%`;
  const over = used + ready > b.cap;
  $("#box-hint").textContent = `ชั้น ${b.shelf} · ใช้ ${used}/${b.cap} ช่อง${ready ? ` → หลังบันทึก ${used + ready}/${b.cap}` : ""}${over ? " · เกินความจุ เลือกกล่องอื่น" : ""}`;
  $("#box-hint").className = over ? "field__error" : "field__hint";
  const missing = tray.filter((t) => !t.id).length;
  // unreadable items never block the readable ones: they stay listed as "รอใส่ ID"
  $("#intake-save").disabled = !ready || over;
  $("#intake-save").textContent = !ready ? "บันทึกเข้าคลัง"
    : missing ? `บันทึก ${ready} ชิ้น · พักชิ้นที่อ่านไม่ออก ${missing} ชิ้นไว้ก่อน` : `บันทึก ${ready} ชิ้นเข้าคลัง`;
  const gap = nextGap();
  $("#intake-id").placeholder = gap ? `พิมพ์ ID ของชิ้นที่ ${gaps().indexOf(gap) + 1} (${where(gap)}) แล้วกด Enter` : "สแกน / พิมพ์ ID แล้วกด Enter";
}

function renderIntake() {
  const slots = trayKind === "slide" ? 10 : 18;
  const el = $("#tray");
  el.className = `bezel__screen tray${trayKind === "block" ? " tray--block" : ""}`;
  const g = gaps(), cur0 = nextGap();
  el.innerHTML = tray.some((t) => t.slot >= 0)
    ? frameSlots(tray, slots, g, cur0)
    : `<span class="tray__empty">วางถาดใต้กล้อง แล้วกด “ถ่ายภาพถาด”</span>`;

  $("#tray-count").textContent = `${tray.length} ชิ้น`;
  // unreadable items first: they are the ones that need a person
  const order = tray.map((t, i) => [t, i]).sort((a, b) => !b[0].id - !a[0].id);
  $("#tray-list").innerHTML = tray.length
    ? order.map(([t, i]) => t.id ? `
      <div class="data-row">
        <div class="data-row__body">
          <div class="data-row__title"><span class="mono">${esc(t.id)}</span></div>
          <div class="data-row__meta">${TYPE[trayKind]} · ${t.src || "อ่านจากภาพ"}</div>
        </div>
        <button class="icon-btn" type="button" data-del="${i}" aria-label="ลบรายการนี้">✕</button>
      </div>` : `
      <div class="data-row${t === cur0 ? " data-row--active" : ""}">
        <button class="data-row__body data-row--click gap" type="button" data-gap="${i}" aria-pressed="${t === cur0}">
          <div class="data-row__title"><span class="badge badge--warn">${t.slot < 0 ? "รอใส่ ID" : "อ่านไม่ออก"} ${g.indexOf(t) + 1}</span><b>${esc(where(t))}</b></div>
          <div class="data-row__meta">${t === cur0 ? "ช่อง ID ด้านบนจะกรอกให้ชิ้นนี้" : "แตะเพื่อกรอก ID ชิ้นนี้"}</div>
        </button>
        <button class="icon-btn" type="button" data-del="${i}" aria-label="ลบรายการนี้">✕</button>
      </div>`).join("")
    : `<div class="empty">ยังไม่มีรายการ<span class="micro">ถ่ายภาพถาด หรือสแกนทีละชิ้น</span></div>`;

  const opts = Object.values(db.boxes).filter((b) => b.type === trayKind);
  const ready = tray.filter((t) => t.id).length;
  const fit = opts.find((b) => boxCount(b.no) + ready <= b.cap);
  const cur = $("#intake-box").value;
  $("#intake-box").innerHTML = opts.map((b) => `<option value="${b.no}">กล่อง ${b.no} · ชั้น ${b.shelf} · ว่าง ${b.cap - boxCount(b.no)}</option>`).join("");
  $("#intake-box").value = opts.some((b) => b.no === cur) && boxCount(cur) + ready <= db.boxes[cur].cap ? cur : (fit || opts[0]).no;
  renderBoxHint();
}

$("#intake-save").addEventListener("click", () => {
  const no = $("#intake-box").value;
  const t = iso(today());
  const done = tray.filter((x) => x.id);
  done.forEach(({ id, src }) => {
    db.items[id] = { id, type: trayKind, box: no, status: "in", loan: null, log: [{ t, a: "รับเข้า", d: `กล่อง ${no}`, src: src || "โมเดล" }] };
  });
  save();
  tray = parked();
  toast(`บันทึก ${done.length} ชิ้นเข้ากล่อง ${no} (ชั้น ${db.boxes[no].shelf}) แล้ว${tray.length ? ` · พักไว้ ${tray.length} ชิ้น รอใส่ ID` : ""}`);
  renderIntake();
});

// ------------------------------------------------------------------ search

let filter = "all";
let selected = null;
segmented($("#page-search .row"), (b) => { filter = b.dataset.filter; renderSearch(); });
$("#q").addEventListener("input", renderSearch);
$("#results").addEventListener("click", (e) => {
  const r = e.target.closest("[data-id]");
  if (r) { selected = r.dataset.id; renderSearch(); }
});

function renderSearch() {
  const all = Object.values(db.items);
  const out = all.filter((i) => i.status === "out");
  const late = out.filter(isOverdue);
  $("#stats").innerHTML = [
    [all.length.toLocaleString("th-TH"), "ชิ้นในระบบ"],
    [Object.keys(db.boxes).length, "กล่อง"],
    [out.length, "กำลังถูกยืม"],
    [late.length, "เกินกำหนดคืน", late.length ? "stat--warn" : ""],
  ].map(([v, l, c = ""]) => `<div class="stat ${c}"><div class="stat__value">${v}</div><div class="stat__label">${l}</div></div>`).join("");

  const q = norm($("#q").value).replace(/\s+/g, "");
  let rows = all.filter((i) => !q || i.id.replace(/-/g, "").includes(q.replace(/-/g, "")) || i.box === q.padStart(3, "0"));
  if (filter === "slide" || filter === "block") rows = rows.filter((i) => i.type === filter);
  if (filter === "out") rows = rows.filter((i) => i.status === "out");
  if (filter === "overdue") rows = rows.filter(isOverdue);
  const shown = rows.slice(0, 40);
  if (!selected || !db.items[selected]) selected = shown[0] && shown[0].id;

  $("#results").innerHTML = shown.length
    ? shown.map((it) => `
      <button type="button" class="data-row data-row--click${it.id === selected ? " data-row--active" : ""}" data-id="${esc(it.id)}">
        ${loc(it)}
        <div class="data-row__body">
          <div class="data-row__title"><span class="mono">${esc(it.id)}</span><span class="badge">${TYPE[it.type]}</span></div>
          <div class="data-row__meta">${it.status === "out" ? `ยืมโดย ${esc(it.loan.name)} · ${esc(it.loan.dept)}` : `เก็บในกล่อง ${it.box}`}</div>
        </div>
        ${statusPill(it)}
      </button>`).join("") +
      (rows.length > shown.length ? `<p class="micro">แสดง 40 จาก ${rows.length} รายการ พิมพ์ ID ให้ละเอียดขึ้นเพื่อกรอง</p>` : "")
    : `<div class="empty">ไม่พบ “${esc($("#q").value)}”<span class="micro">ลองพิมพ์เฉพาะตัวเลข หรือตรวจว่าของชิ้นนี้รับเข้าระบบแล้วหรือยัง</span><a class="btn btn--outline btn--sm" href="#intake">ไปหน้ารับเข้า</a></div>`;

  const it = selected && db.items[selected];
  $("#detail").innerHTML = it ? `
    <div class="panel__head"><span class="mono">${esc(it.id)}</span>${statusPill(it)}</div>
    <div class="panel__body stack">
      <div class="row">${loc(it)}<p class="body-s">${it.status === "in" ? `เดินไปชั้น <b>${db.boxes[it.box].shelf}</b> เปิดกล่อง <b>${it.box}</b>` : `ช่องในกล่อง ${it.box} ถูกจองไว้รอคืน`}</p></div>
      ${it.status === "out" ? `<dl class="kv"><dt>ผู้ยืม</dt><dd>${esc(it.loan.name)}</dd><dt>หน่วยงาน</dt><dd>${esc(it.loan.dept)}</dd><dt>เหตุผล</dt><dd>${esc(it.loan.reason)}</dd><dt>ยืมเมื่อ</dt><dd>${thDate(it.loan.out)}</dd><dt>ครบกำหนด</dt><dd>${thDate(it.loan.due)}</dd></dl>` : ""}
      <div class="row">
        ${it.status === "in" ? `<a class="btn btn--primary btn--sm" href="#borrow" data-borrow="${esc(it.id)}">ยืมชิ้นนี้</a>` : `<a class="btn btn--outline btn--sm" href="#return" data-return="${esc(it.id)}">รับคืนชิ้นนี้</a>`}
      </div>
      <hr class="divider">
      <h3 class="h4">ประวัติ</h3>
      <ol class="timeline">${[...it.log].reverse().map((l) => `<li><span><b>${esc(l.a)}</b> · ${esc(l.d)}<br><span class="micro">${thDate(l.t)} · ID จาก${esc(l.src)}</span></span></li>`).join("")}</ol>
    </div>` : `<div class="panel__body"><p class="body-s">เลือกรายการเพื่อดูรายละเอียด</p></div>`;
}

$("#detail").addEventListener("click", (e) => {
  const b = e.target.closest("[data-borrow]");
  if (b) { basket = [b.dataset.borrow]; }
  const r = e.target.closest("[data-return]");
  if (r) pendingReturn = r.dataset.return;
});

// ------------------------------------------------------------------ borrow

let basket = [];
const viaPhoto = new Set(); // basket ids the camera read, for the log
let bshot = []; // last borrow photo: {id, slot, pos, err}; id null = unreadable
const bGaps = () => bshot.filter((s) => !s.id);
segmented($("#b-reason"));

function basketError(id) {
  const it = db.items[id];
  if (!it) return `ไม่พบ ${id} ในระบบ`;
  if (it.status === "out") return `${id} ถูกยืมอยู่ (${it.loan.name}) ยังไม่คืน`;
  if (basket.includes(id)) return `${id} อยู่ในใบยืมแล้ว`;
  return "";
}

function addToBasket(raw) {
  const id = norm(raw);
  if (!id) return;
  const err = basketError(id);
  $("#borrow-err").textContent = err;
  $("#borrow-id").classList.toggle("input--error", !!err);
  if (!err) {
    basket.push(id);
    const gap = bGaps()[0]; // a scan after a photo fills its unreadable slot
    if (gap) gap.id = id;
  }
  renderBorrow();
}

// one photo of up to 10 picked items: every readable one goes on the loan
let snapArmed = 0;
$("#borrow-snap").addEventListener("click", () => {
  const left = bGaps().length;
  // unreadable items are not on the loan yet: a new photo would drop them silently
  if (left && Date.now() - snapArmed > 4000) {
    snapArmed = Date.now();
    toast(`ยังมี ${left} ชิ้นที่อ่านไม่ออกและยังไม่ได้ใส่ ID · กดถ่ายอีกครั้งเพื่อข้ามชิ้นนั้น`, true);
    return;
  }
  snapArmed = 0;
  const pool = Object.values(db.items).filter((i) => i.status === "in" && !basket.includes(i.id)).sort(() => Math.random() - 0.5);
  const n = 1 + Math.floor(Math.random() * 10);
  const picked = pool.slice(0, n);
  // sometimes a slide that is still on loan is mixed in, to show the check
  const stray = Math.random() < 0.3 && Object.values(db.items).find((i) => i.status === "out");
  if (stray && picked.length > 1) picked[Math.floor(Math.random() * picked.length)] = stray;
  const bad = new Set(Array.from({ length: Math.floor(Math.random() * 3) }, () => Math.floor(Math.random() * picked.length)));
  bshot = picked.map((it, k) => {
    if (bad.has(k)) return { id: null, slot: k, pos: framePos(k) };
    const err = basketError(it.id);
    if (!err) { basket.push(it.id); viaPhoto.add(it.id); }
    return { id: it.id, slot: k, pos: framePos(k), err };
  });
  $("#borrow-err").textContent = bshot.filter((s) => s.err).map((s) => `${s.pos}: ${s.err} · เอาชิ้นนี้ออก`).join(" / ");
  renderBorrow();
  const miss = bGaps().length, ok = bshot.filter((s) => s.id && !s.err).length;
  toast(`ใส่ใบยืม ${ok} ชิ้นจากภาพเดียว${miss ? ` · อ่านไม่ออก ${miss} ชิ้น` : ""}`, miss > 0 || bshot.some((s) => s.err));
  if (miss) deskFocus("#borrow-id");
});

$("#borrow-add").addEventListener("submit", (e) => { e.preventDefault(); addToBasket($("#borrow-id").value); $("#borrow-id").value = ""; });
$("#borrow-demo").addEventListener("click", () => {
  const pool = Object.values(db.items).filter((i) => i.status === "in" && !basket.includes(i.id));
  [0, 7, 31].forEach((k) => pool[k * 3] && basket.push(pool[k * 3].id));
  $("#borrow-err").textContent = "";
  $("#borrow-id").classList.remove("input--error");
  renderBorrow();
});
$("#picklist").addEventListener("click", (e) => {
  const b = e.target.closest("[data-del]");
  if (b) {
    basket = basket.filter((x) => x !== b.dataset.del);
    bshot = bshot.filter((s) => s.id !== b.dataset.del); // the photo stops showing it as on the loan
    renderBorrow();
  }
});
$("#b-name").addEventListener("input", renderBorrow);

function renderBorrow() {
  if (!$("#b-due").value) $("#b-due").value = iso(new Date(today().getTime() + 14 * DAY));
  $("#b-due").min = iso(today());
  $("#basket-count").textContent = `${basket.length} ชิ้น`;
  const g = bGaps();
  $("#borrow-frame").innerHTML = bshot.length ? frameSlots(bshot, 10, g, g[0]) : `<span class="tray__empty">วางของที่หยิบมาใต้กล้อง แล้วกด “ถ่ายภาพของที่จะยืม”</span>`;
  $("#borrow-id").placeholder = g.length ? `ชิ้นที่ 1 อ่านไม่ออก (${g[0].pos}): สแกน / พิมพ์ ID` : "สแกน / พิมพ์ ID แล้วกด Enter";
  const groups = {};
  basket.forEach((id) => (groups[db.items[id].box] ||= []).push(id));
  const order = Object.keys(groups).sort((a, b) => db.boxes[a].shelf.localeCompare(db.boxes[b].shelf) || a.localeCompare(b));
  $("#picklist").innerHTML = basket.length
    ? `<p class="micro">เรียงตามชั้นและกล่อง หยิบตามลำดับนี้</p>` + order.map((no, i) => `
      <div class="pick">
        <div class="pick__head"><span class="badge badge--brand">${i + 1}</span><b>ชั้น ${db.boxes[no].shelf} · กล่อง ${no}</b><span class="micro">${groups[no].length} ชิ้น</span></div>
        <div class="pick__items">${groups[no].map((id) => `<span class="chip mono">${esc(id)}<button type="button" class="icon-btn" data-del="${esc(id)}" aria-label="เอา ${esc(id)} ออก">✕</button></span>`).join("")}</div>
      </div>`).join("")
    : `<div class="empty">ยังไม่มีของในใบหยิบ<span class="micro">สแกน ID ตามที่แพทย์ขอ</span></div>`;
  $("#borrow-save").disabled = !basket.length || !$("#b-name").value.trim();
}

$("#borrow-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const loan = { name: $("#b-name").value.trim(), dept: $("#b-dept").value.trim() || "-", reason: pressed($("#b-reason")).textContent, out: iso(today()), due: $("#b-due").value };
  basket.forEach((id) => {
    const it = db.items[id];
    it.status = "out";
    it.loan = { ...loan };
    it.log.push({ t: loan.out, a: "ยืม", d: `${loan.name} · ${loan.dept} · ${loan.reason}`, src: viaPhoto.has(id) ? "ภาพถ่าย" : "สแกน" });
  });
  save();
  toast(`บันทึกการยืม ${basket.length} ชิ้น ให้ ${loan.name} · คืนภายใน ${thDate(loan.due)}`);
  basket = []; bshot = []; viaPhoto.clear(); $("#borrow-err").textContent = "";
  $("#b-name").value = ""; $("#b-dept").value = "";
  renderBorrow();
});

// ------------------------------------------------------------------ return

let pendingReturn = null;
$("#return-add").addEventListener("submit", (e) => { e.preventDefault(); doReturn($("#return-id").value); $("#return-id").value = ""; });
$("#out-list").addEventListener("click", (e) => { const b = e.target.closest("[data-ret]"); if (b) doReturn(b.dataset.ret); });

function markReturned(it, src) {
  const late = isOverdue(it) ? daysLate(it) : 0;
  it.log.push({ t: iso(today()), a: "คืน", d: `กลับกล่อง ${it.box}${late ? ` · ช้า ${late} วัน` : ""}`, src });
  db.returnedToday.unshift({ id: it.id, box: it.box, who: it.loan.name, late });
  it.status = "in"; it.loan = null;
  return late;
}

// one photo of up to 10 returned slides: read ones are returned at once, unreadable ones wait for a scan
let shot = []; // {id, slot, pos, box, late}; id null = unreadable
const shotGaps = () => shot.filter((s) => !s.id);

$("#return-snap").addEventListener("click", () => {
  const out = Object.values(db.items).filter((i) => i.status === "out");
  if (!out.length) { toast("ไม่มีของค้างคืน · ลองยืมของก่อนที่หน้ายืม", true); return; }
  const picked = out.sort(() => Math.random() - 0.5).slice(0, 1 + Math.floor(Math.random() * Math.min(10, out.length)));
  const bad = new Set(Array.from({ length: Math.floor(Math.random() * 3) }, () => Math.floor(Math.random() * picked.length)));
  shot = picked.map((it, k) => {
    const pos = framePos(k);
    return bad.has(k) ? { id: null, slot: k, pos } : { id: it.id, slot: k, pos, box: it.box, late: markReturned(it, "ภาพถ่าย") };
  });
  save();
  renderShot();
  renderReturn(false);
  const miss = shotGaps().length;
  toast(`คืน ${shot.length - miss} ชิ้นจากภาพเดียว${miss ? ` · อ่านไม่ออก ${miss} ชิ้น` : ""}`, miss > 0);
  if (miss) deskFocus("#return-id");
});

function renderShot() {
  const g = shotGaps();
  $("#return-frame").innerHTML = shot.length ? frameSlots(shot, 10, g, g[0]) : `<span class="tray__empty">วางของที่คืนใต้กล้อง แล้วกด “ถ่ายภาพของที่คืน”</span>`;
  $("#return-id").placeholder = g.length ? `พิมพ์ / สแกน ID ของชิ้นที่ 1 (${g[0].pos})` : "ชิ้นที่กล้องอ่านไม่ออก: สแกน / พิมพ์ ID";
  if (!shot.length) return;
  const groups = {};
  shot.filter((s) => s.id).forEach((s) => (groups[s.box] ||= []).push(s));
  const done = shot.length - g.length;
  $("#return-result").innerHTML = `
    <div class="panel">
      <div class="panel__head"><h2 class="h3">คืนแล้ว ${done} ชิ้น · ใส่กลับ ${Object.keys(groups).length} กล่อง</h2>
        ${g.length ? `<span class="badge badge--warn">อ่านไม่ออก ${g.length} ชิ้น</span>` : `<span class="badge badge--ok">อ่านครบ</span>`}</div>
      <div class="panel__body stack">
        ${g.map((s, i) => `<div class="data-row data-row--active"><div class="data-row__body">
            <div class="data-row__title"><span class="badge badge--warn">อ่านไม่ออก ${i + 1}</span><b>${esc(s.pos)}</b></div>
            <div class="data-row__meta">ยังไม่ได้คืน · ${i ? "รอต่อจากชิ้นก่อนหน้า" : "สแกนหรือพิมพ์ ID ชิ้นนี้ในช่องด้านซ้าย"}</div></div></div>`).join("")}
        ${Object.entries(groups).sort(([a], [b]) => a.localeCompare(b)).map(([no, list]) => `
          <div class="pick">
            <div class="pick__head">${loc({ box: no, status: "in" })}
              <div class="pick__items">${list.map((s) => `<span class="chip mono">${esc(s.id)}${s.late ? ` · ช้า ${s.late} วัน` : ""}</span>`).join("")}</div>
            </div>
          </div>`).join("")}
      </div>
    </div>`;
}

function doReturn(raw) {
  const id = norm(raw);
  if (!id) return;
  const it = db.items[id];
  const res = $("#return-result");
  if (!it || it.status !== "out") {
    // keep the photo's box list on screen: it is what the staff is working from
    if (shot.length) { toast(it ? `${id} ไม่ได้ถูกยืมอยู่ (อยู่ในกล่อง ${it.box}) ตรวจว่าสแกนถูกชิ้นไหม` : `ไม่พบ ${id} ตรวจ ID อีกครั้ง`, true); return; }
    res.innerHTML =`<div class="answer answer--bad"><div><p class="h3">${it ? `${esc(id)} ไม่ได้ถูกยืมอยู่` : `ไม่พบ ${esc(id)}`}</p><p class="body-s">${it ? `ของชิ้นนี้อยู่ในกล่อง ${it.box} อยู่แล้ว ตรวจว่าสแกนถูกชิ้นไหม` : "ตรวจ ID อีกครั้ง หรือรับเข้าเป็นของใหม่ที่หน้ารับเข้า"}</p></div></div>`;
    return;
  }
  const late = markReturned(it, "สแกน");
  const b = db.boxes[it.box];
  save();
  const gap = shotGaps()[0];
  if (gap) { Object.assign(gap, { id, box: it.box, late }); renderShot(); renderReturn(false); return; } // fills the unreadable slot in the photo
  res.innerHTML = `
    <div class="answer">
      <div><p class="eyebrow">ใส่กลับกล่อง</p><div class="answer__box">${it.box}</div></div>
      <div class="stack stack--tight">
        <p class="h2">ชั้น ${b.shelf}</p>
        <p class="body"><span class="mono">${esc(id)}</span> · ${TYPE[it.type]}</p>
        ${late ? `<span class="pill pill--bad">คืนช้า ${late} วัน</span>` : `<span class="pill pill--ok">คืนตรงเวลา</span>`}
      </div>
    </div>`;
  renderReturn(false);
}

function renderReturn(clear = true) {
  if (clear) { shot = []; renderShot(); $("#return-result").innerHTML = ""; }
  if (clear && pendingReturn) { const id = pendingReturn; pendingReturn = null; doReturn(id); return; }
  const out = Object.values(db.items).filter((i) => i.status === "out").sort((a, b) => a.loan.due.localeCompare(b.loan.due));
  $("#out-count").textContent = `${out.length} ชิ้น`;
  $("#out-list").innerHTML = out.length ? out.map((it) => `
    <div class="data-row">
      ${loc(it)}
      <div class="data-row__body">
        <div class="data-row__title"><span class="mono">${esc(it.id)}</span></div>
        <div class="data-row__meta">${esc(it.loan.name)} · ${esc(it.loan.dept)}</div>
        <div class="mt-2">${statusPill(it)}</div>
      </div>
      <button class="btn btn--outline btn--sm" type="button" data-ret="${esc(it.id)}">คืน</button>
    </div>`).join("") : `<div class="empty">ไม่มีของค้างคืน</div>`;
  $("#returned-list").innerHTML = db.returnedToday.length ? db.returnedToday.slice(0, 12).map((r) => `
    <div class="data-row">
      <div class="data-row__body"><div class="data-row__title"><span class="mono">${esc(r.id)}</span></div><div class="data-row__meta">${esc(r.who)}${r.late ? ` · ช้า ${r.late} วัน` : ""}</div></div>
      <span class="badge badge--ok">→ กล่อง ${esc(r.box)}</span>
    </div>`).join("") : `<div class="empty">ยังไม่มีการคืนในรอบนี้</div>`;
}

route();
