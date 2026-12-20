// SlideQR Archive: one page, hash routes, talks to /api. All data comes from the server.
"use strict";

// ------------------------------------------------------------------ helpers
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const app = $("#app");
let ME = null;

const thDate = (iso, opt = {}) => {
  if (!iso) return "—";
  const d = new Date(iso.length <= 10 ? iso + "T00:00:00" : iso.replace(" ", "T"));
  return isNaN(d) ? esc(iso) : d.toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit", ...opt });
};
const thTime = (iso) => (iso ? thDate(iso) + " " + iso.slice(11, 16) : "—");
const isoIn = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return d.toLocaleDateString("sv"); };
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

function toast(msg, bad = false) {
  const host = $("#toasts");
  while (host.children.length >= 2) host.firstChild.remove();
  const el = document.createElement("div");
  el.className = "toast" + (bad ? " toast--bad" : "");
  el.textContent = msg;
  host.append(el);
  setTimeout(() => el.remove(), 4000);
}

async function api(path, { method = "GET", body, form } = {}) {
  const headers = {};
  if (method !== "GET" && ME) headers["X-CSRF"] = ME.csrf;
  if (body) headers["Content-Type"] = "application/json";
  const res = await fetch("/api" + path, { method, headers, body: form || (body && JSON.stringify(body)), credentials: "same-origin" });
  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (res.status === 401 && path !== "/login" && path !== "/me") { ME = null; route(); throw new Error(data.detail || "กรุณาเข้าสู่ระบบ"); }
  if (!res.ok) throw new Error(typeof data.detail === "string" ? data.detail : "เกิดข้อผิดพลาด ลองใหม่อีกครั้ง");
  return data;
}

// wrap a click/submit handler: disable the button, show errors as a toast
const guard = (fn) => async (e) => {
  e.preventDefault?.();
  const btn = e.submitter || e.currentTarget;
  if (btn && btn.disabled) return;
  if (btn && "disabled" in btn) btn.disabled = true;
  try { await fn(e); } catch (err) { toast(err.message, true); } finally { if (btn && "disabled" in btn) btn.disabled = false; }
};

// ------------------------------------------------------------------ shared vocabulary
const STATE = {
  in: ["in", "อยู่ในคลัง"],
  out: ["out", "ถูกยืมอยู่"],
  check: ["check", "รอตรวจสอบ"],
  absent: ["absent", "ไม่มีในทะเบียนบล็อก"],
};
const pill = (state, extra = "") => { const [c, t] = STATE[state]; return `<span class="pill pill--${c}">${t}${extra}</span>`; };
const addr = (h, xl = false) => h && h.collection ? `<span class="addr${xl ? " addr--xl" : ""}"><span><small>ชุด</small><b>${esc(h.collection)}</b></span><span class="addr__box"><small>กล่อง</small><b>${h.box ?? "?"}</b></span></span>` : "";
const blocks = (h) => h.blocks ? `<span class="blocks">${h.blocks.slice(0, 24).map((b) => `<span class="blk">${esc(b)}</span>`).join("")}${h.blocks.length > 24 ? `<span class="blk">+${h.blocks.length - 24}</span>` : ""}</span>` : (h.blocks_raw ? `<span class="blk">${esc(h.blocks_raw)}</span>` : "");

function stateNote(c) {
  const out = c.loans.find((l) => l.status === "out");
  if (c.state === "out" && out) return out.overdue ? `เกินกำหนดคืน (${thDate(out.due_date)})` : `กำหนดคืน ${thDate(out.due_date)}`;
  if (c.state === "check") return "มีบันทึกยืมออกใน Excel แต่ไม่มีบันทึกการคืน ห้องคลังจะตรวจให้";
  if (c.state === "absent") return "ไม่พบในทะเบียนบล็อก (สไลด์อาจยังอยู่ในชั้นสไลด์ ห้องคลังจะค้นให้)";
  return c.holdings.length > 1 ? `เก็บไว้ ${c.holdings.length} ที่` : "";
}

function caseRow(c, link = true) {
  const id = link ? `<a class="case__id" href="#case/${esc(c.case_no)}">${esc(c.case_no)}</a>` : `<span class="case__id">${esc(c.case_no)}</span>`;
  return `<div class="case">${id}<div class="case__holds">${c.holdings.map((h) => addr(h)).join("")}</div>${pill(c.state)}
    <div class="case__meta">${esc(stateNote(c))}</div></div>`;
}

// ------------------------------------------------------------------ shell
const NAV = {
  archivist: [["today", "งานวันนี้"], ["search", "ค้นหา"], ["return", "รับคืน"], ["loans", "ยืมออก"], ["intake", "รับเข้า"], ["import", "นำเข้า Excel"], ["people", "ผู้ใช้"]],
  borrower: [["request", "ขอเบิก"], ["mine", "คำขอของฉัน"], ["search", "ค้นหา"]],
};

function shell(page) {
  const nav = NAV[ME.role].map(([k, t]) => `<a href="#${k}" ${k === page ? 'aria-current="page"' : ""}>${t}${k === "today" ? '<span class="count hide" id="qcount"></span>' : ""}</a>`).join("");
  app.innerHTML = `
  <header class="top"><div class="top__in">
    <a class="brand" href="#"><span class="brand__mark" aria-hidden="true"></span>SlideQR Archive</a>
    <nav class="nav" aria-label="เมนูหลัก">${nav}</nav>
    <form class="gsearch" id="gsearch" role="search"><input id="gq" type="search" placeholder="ค้นเลข Surgical / สแกน" aria-label="ค้นหาเลข Surgical" autocomplete="off"><span class="kbd">/</span></form>
    <div class="who"><a class="who__name" href="#account" title="บัญชีของฉัน / เปลี่ยนรหัสผ่าน">${esc(ME.name)}</a><span class="role">${ME.role === "archivist" ? "ห้องคลัง" : "ผู้ยืม"}</span>
      <button class="btn btn--ghost" id="logout" type="button">ออก</button></div>
  </div></header>
  <main id="view"></main>`;
  $("#logout").onclick = guard(async () => { await api("/logout", { method: "POST" }); ME = null; location.hash = ""; route(); });
  $("#gsearch").onsubmit = (e) => { e.preventDefault(); const q = $("#gq").value.trim(); if (q) location.hash = "search/" + encodeURIComponent(q); };
  if (ME.role === "archivist") api("/overview").then((o) => { const el = $("#qcount"); if (el && o.open_requests) { el.textContent = o.open_requests; el.classList.remove("hide"); } }).catch(() => {});
  return $("#view");
}

document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && $("#gq")) { e.preventDefault(); $("#gq").focus(); }
});

// ------------------------------------------------------------------ router
async function route() {
  const [page, ...rest] = location.hash.slice(1).split("/");
  const arg = decodeURIComponent(rest.join("/"));
  if (page === "setup") return pageSetup(arg);
  if (!ME) {
    try { ME = await api("/me"); } catch { return pageLogin(); }
  }
  const pages = ME.role === "archivist"
    ? { today: pageToday, search: pageSearch, case: pageCase, return: pageReturn, loans: pageLoans, intake: pageIntake, import: pageImport, people: pagePeople, account: pageAccount }
    : { request: pageRequest, mine: pageMine, search: pageSearch, case: pageCase, account: pageAccount };
  const fn = pages[page] || pages[ME.role === "archivist" ? "today" : "request"];
  const name = Object.keys(pages).find((k) => pages[k] === fn);
  const view = shell(name === "case" ? "search" : name);
  window.scrollTo({ top: 0 });
  try { await fn(view, arg); } catch (err) { view.innerHTML = `<div class="card empty"><b>โหลดไม่สำเร็จ</b>${esc(err.message)}</div>`; }
}
window.addEventListener("hashchange", route);

// ------------------------------------------------------------------ login and first password
function pageLogin() {
  app.innerHTML = `<div class="auth"><form class="auth__card" id="login">
    <span class="brand"><span class="brand__mark" aria-hidden="true"></span>SlideQR Archive</span>
    <div><h1>เข้าสู่ระบบ</h1><p class="muted">ระบบยืม-คืนสไลด์และพาราฟินบล็อก หน่วยพยาธิวิทยา</p></div>
    <label>ชื่อผู้ใช้<input name="username" autocomplete="username" required autocapitalize="none" spellcheck="false"></label>
    <label>รหัสผ่าน<input name="password" type="password" autocomplete="current-password" required></label>
    <div class="notice notice--bad hide" id="err"></div>
    <button class="btn btn--primary btn--lg">เข้าสู่ระบบ</button>
    <p class="small">ยังไม่มีบัญชี หรือลืมรหัสผ่าน: ขอลิงก์ตั้งรหัสจากเจ้าหน้าที่ห้องคลัง</p>
  </form></div>`;
  const f = $("#login");
  f.username.value = sessionStorage.getItem("last-user") || "";
  (f.username.value ? f.password : f.username).focus();
  f.onsubmit = guard(async () => {
    try {
      ME = await api("/login", { method: "POST", body: { username: f.username.value, password: f.password.value } });
      sessionStorage.setItem("last-user", f.username.value);
      route();
    } catch (err) { const e = $("#err"); e.textContent = err.message; e.classList.remove("hide"); f.password.value = ""; f.password.focus(); }
  });
}

async function pageSetup(token) {
  let info;
  try { info = await api("/setup/check", { method: "POST", body: { token } }); } catch (err) {
    app.innerHTML = `<div class="auth"><div class="auth__card"><h1>ลิงก์ใช้ไม่ได้</h1><p>${esc(err.message)}</p><a class="btn" href="#">ไปหน้าเข้าสู่ระบบ</a></div></div>`;
    return;
  }
  app.innerHTML = `<div class="auth"><form class="auth__card" id="setup">
    <span class="brand"><span class="brand__mark" aria-hidden="true"></span>SlideQR Archive</span>
    <div><h1>ตั้งรหัสผ่าน</h1><p class="muted">สวัสดี ${esc(info.name)} · ชื่อผู้ใช้ของคุณคือ <b class="mono">${esc(info.username)}</b></p></div>
    <input type="text" name="username" value="${esc(info.username)}" autocomplete="username" class="hide" readonly>
    <label>รหัสผ่านใหม่ <span class="hint">อย่างน้อย 10 ตัวอักษร ใช้เป็นประโยคสั้นๆ ก็ได้</span><input name="pw" type="password" autocomplete="new-password" minlength="10" required></label>
    <label>พิมพ์อีกครั้ง<input name="pw2" type="password" autocomplete="new-password" required></label>
    <div class="notice notice--bad hide" id="err"></div>
    <button class="btn btn--primary btn--lg">บันทึกรหัสผ่าน</button>
    <p class="small">ลิงก์นี้ใช้ได้ครั้งเดียว ห้องคลังไม่เห็นรหัสผ่านของคุณ</p>
  </form></div>`;
  const f = $("#setup");
  f.pw.focus();
  f.onsubmit = guard(async () => {
    const e = $("#err");
    if (f.pw.value !== f.pw2.value) { e.textContent = "รหัสผ่านสองช่องไม่ตรงกัน"; e.classList.remove("hide"); return; }
    try {
      await api("/setup", { method: "POST", body: { token, password: f.pw.value } });
      sessionStorage.setItem("last-user", info.username);
      toast("ตั้งรหัสผ่านแล้ว เข้าสู่ระบบได้เลย");
      history.replaceState(null, "", location.pathname);
      ME = null; pageLogin();
    } catch (err) { e.textContent = err.message; e.classList.remove("hide"); }
  });
}

// ------------------------------------------------------------------ my account: change password, sign out everywhere
async function pageAccount(view) {
  view.innerHTML = `
  <div class="head"><div><h1>บัญชีของฉัน</h1><p>${esc(ME.name)} · ชื่อผู้ใช้ <b class="mono">${esc(ME.username)}</b></p></div></div>
  <div class="split">
    <form class="card fields" id="pwf">
      <h3>เปลี่ยนรหัสผ่าน</h3>
      <input type="text" name="username" value="${esc(ME.username)}" autocomplete="username" class="hide" readonly>
      <label>รหัสผ่านปัจจุบัน<input name="old" type="password" autocomplete="current-password" required></label>
      <label>รหัสผ่านใหม่ <span class="hint">อย่างน้อย 10 ตัวอักษร ใช้เป็นประโยคสั้นๆ ก็ได้</span><input name="pw" type="password" autocomplete="new-password" minlength="10" required></label>
      <label>พิมพ์รหัสใหม่อีกครั้ง<input name="pw2" type="password" autocomplete="new-password" required></label>
      <div class="notice notice--bad hide" id="err"></div>
      <button class="btn btn--primary">บันทึกรหัสผ่านใหม่</button>
      <p class="small">เปลี่ยนแล้ว เครื่องอื่นที่เคยเข้าสู่ระบบไว้จะถูกออกจากระบบทันที เครื่องนี้ยังใช้ต่อได้</p>
    </form>
    <div class="card stack">
      <h3>ออกจากระบบทุกเครื่อง</h3>
      <p class="small">ใช้เมื่อทำมือถือหาย หรือลืมออกจากระบบบนคอมพิวเตอร์ส่วนกลาง ทุกเครื่องรวมเครื่องนี้ต้องเข้าสู่ระบบใหม่</p>
      <button class="btn" id="outall" type="button">ออกจากระบบทุกเครื่อง</button>
      <p class="small">ลืมรหัสผ่าน: ${ME.role === "archivist" ? "ผู้ดูแลระบบออกลิงก์ตั้งรหัสใหม่ได้ด้วยคำสั่ง <span class=\"mono\">python -m app.manage link " + esc(ME.username) + "</span>" : "ขอลิงก์ตั้งรหัสใหม่จากเจ้าหน้าที่ห้องคลัง"}</p>
    </div>
  </div>`;
  const f = $("#pwf"), e = $("#err");
  f.onsubmit = guard(async () => {
    e.classList.add("hide");
    if (f.pw.value !== f.pw2.value) { e.textContent = "รหัสผ่านใหม่สองช่องไม่ตรงกัน"; e.classList.remove("hide"); return; }
    try {
      ME = await api("/password", { method: "POST", body: { old: f.old.value, new: f.pw.value } });
      f.reset(); toast("เปลี่ยนรหัสผ่านแล้ว");
    } catch (err) { e.textContent = err.message; e.classList.remove("hide"); }
  });
  $("#outall").onclick = guard(async () => {
    if (!confirm("ออกจากระบบทุกเครื่อง รวมเครื่องนี้ด้วย?")) return;
    await api("/logout-all", { method: "POST" }); ME = null; location.hash = ""; route();
  });
}

// ------------------------------------------------------------------ reading labels from one photo (archivist)
let shotUrl = null;
const photoButton = (id, text) => `<label class="btn btn--photo"><input type="file" id="${id}" accept="image/*" capture="environment" class="visually-hidden">${text}</label>`;

async function readPhoto(file, host) {
  if (shotUrl) URL.revokeObjectURL(shotUrl);
  shotUrl = URL.createObjectURL(file);
  host.innerHTML = `<div class="empty"><span class="spin"></span>กำลังอ่านรหัสในรูป…</div>`;
  const fd = new FormData(); fd.append("file", file);
  const r = await api("/read", { method: "POST", form: fd });
  const fs = Math.max(14, Math.round(r.width / 45));
  const poly = (q, cls, label) => {
    const pts = q.map((p) => p.join(",")).join(" ");
    const [x, y] = q[0];
    return `<polygon class="${cls}" points="${pts}"></polygon><text class="${cls}" x="${x}" y="${y - fs * 0.3}" font-size="${fs}">${esc(label)}</text>`;
  };
  host.innerHTML = `<div class="shot"><img alt="รูปที่ถ่าย" src="${shotUrl}"><svg viewBox="0 0 ${r.width} ${r.height}" preserveAspectRatio="none" aria-hidden="true">
    ${r.codes.map((c) => poly(c.quad, c.case_no ? "ok" : "warn", r.codes.length <= 20 ? (c.item || "") : "")).join("")}${r.unread.map((u) => poly(u.quad, "bad", "?" + u.n)).join("")}</svg></div>
    <p class="small">${r.codes.length ? `อ่านได้ ${r.codes.length} ชิ้น จาก ${groupCases(r.codes).length} เคส` : "อ่านรหัสไม่ได้เลย"}${r.unread.length ? ` · อ่านไม่ออก ${r.unread.length} ชิ้น (กรอบแดง) สแกนหรือพิมพ์เลขให้ด้านล่าง` : ""}
    ${r.engine.model ? "" : " · ถ้าในรูปมีมากกว่านี้ ให้สแกนชิ้นที่เหลือทีละชิ้น"}</p>`;
  return r;
}

// one entry per case: 5 blocks of one case read from one photo are one return / one search result
function groupCases(codes) {
  const by = new Map();
  for (const c of codes) {
    const key = c.case_no || c.text;
    if (!by.has(key)) by.set(key, { case_no: c.case_no, text: c.text, case: c.case, items: [] });
    if (c.item) by.get(key).items.push(c.item);
  }
  return [...by.values()];
}
const itemList = (items) => items.length ? `<span class="blocks">${items.map((b) => `<span class="blk">${esc(b)}</span>`).join("")}</span>` : "";

// ------------------------------------------------------------------ borrower: request
// choices are the answers doctors actually gave most often in the old Google Form
const MATERIAL = ["All", "H&E", "IHC", "Special stain", "Block"];
const DELIVER = ["ส่งที่ชั้น 5", "ส่งที่ชั้น 3", "ห้อง IHC", "ส่งสแกน"];
const PURPOSE = ["Review/ทบทวนผลการวินิจฉัยเดิม", "Conference/กิจกรรมวิชาการ", "สำหรับวิจัย", "การเรียนการสอน"];
const chips = (name, list, other = true) => `<div class="chips" role="radiogroup">${list.map((v, i) => `<label><input type="radio" name="${name}" value="${esc(v)}" ${i === 0 ? "checked" : ""}><span>${esc(v)}</span></label>`).join("")}${other ? `<label><input type="radio" name="${name}" value=""><span>อื่นๆ</span></label>` : ""}</div>${other ? `<input name="${name}_other" class="hide" placeholder="ระบุ" maxlength="150">` : ""}`;
const chipValue = (f, name) => { const v = f.querySelector(`input[name="${name}"]:checked`)?.value; return v || f[name + "_other"]?.value.trim() || ""; };
function wireOther(f) {
  $$(".chips", f).forEach((g) => g.addEventListener("change", (e) => {
    const other = f[e.target.name + "_other"];
    if (other) { other.classList.toggle("hide", e.target.value !== ""); if (e.target.value === "") other.focus(); }
  }));
}

async function pageRequest(view) {
  view.innerHTML = `
  <div class="head"><div><div class="eyebrow">แทน Google Form เดิม</div><h1>ขอเบิกสไลด์ / บล็อก</h1>
    <p>พิมพ์เลข Surgical แล้วระบบบอกทันทีว่าของอยู่ในคลังหรือถูกยืมอยู่ ไม่ต้องรอห้องคลังค้นก่อน</p></div></div>
  <div class="split split--wide">
    <form class="card fields" id="req">
      <label>เลข Surgical <span class="hint">ใส่ได้หลายเลข คั่นด้วยเว้นวรรคหรือขึ้นบรรทัดใหม่</span>
        <textarea name="cases" required placeholder="S68-01111&#10;S67-05678" spellcheck="false" autocapitalize="characters"></textarea></label>
      <div class="live" id="live"></div>
      <div class="stack"><b class="small">ต้องการ</b>${chips("material", MATERIAL)}</div>
      <div class="stack"><b class="small">ส่งที่</b>${chips("deliver", DELIVER)}</div>
      <div class="stack"><b class="small">เพื่อ</b>${chips("purpose", PURPOSE)}</div>
      <label>หมายเหตุถึงห้องคลัง <span class="hint">ไม่บังคับ</span><input name="note" maxlength="500" placeholder="เช่น ต้องการด่วนก่อน conference บ่ายนี้"></label>
      <button class="btn btn--primary btn--lg" id="send" disabled>ส่งคำขอ</button>
    </form>
    <aside class="sticky stack"><div class="card card--flush"><div class="card__head"><h3>คำขอล่าสุด</h3><a href="#mine" class="btn btn--ghost">ทั้งหมด</a></div><div id="recent"><div class="empty"><span class="spin"></span></div></div></div></aside>
  </div>`;
  const f = $("#req");
  wireOther(f);
  const check = debounce(async () => {
    const live = $("#live");
    if (!f.cases.value.trim()) { live.innerHTML = ""; $("#send").disabled = true; return; }
    const { cases } = await api("/check?cases=" + encodeURIComponent(f.cases.value));
    $("#send").disabled = !cases.length;
    $("#send").textContent = cases.length ? `ส่งคำขอ ${cases.length} เคส` : "ส่งคำขอ";
    live.innerHTML = cases.length ? cases.map((c) => `<div class="live__row"><span class="mono">${esc(c.case_no)}</span>${pill(c.state)}${c.holdings.map((h) => addr(h)).join("")}<span class="small">${esc(stateNote(c))}</span></div>`).join("")
      : `<div class="small">ยังไม่พบเลข Surgical ในช่องนี้ ตัวอย่าง: S67-05678</div>`;
  }, 280);
  f.cases.addEventListener("input", check);
  f.onsubmit = guard(async () => {
    const body = { cases: f.cases.value, material: chipValue(f, "material"), deliver_to: chipValue(f, "deliver"), purpose: chipValue(f, "purpose"), note: f.note.value };
    if (!body.material || !body.deliver_to || !body.purpose) throw new Error("กรุณาระบุให้ครบ: ต้องการ / ส่งที่ / เพื่อ");
    const r = await api("/requests", { method: "POST", body });
    toast(`ส่งคำขอแล้ว ${r.cases.length} เคส ติดตามสถานะได้ที่ "คำขอของฉัน"`);
    f.cases.value = ""; f.note.value = ""; $("#live").innerHTML = ""; $("#send").disabled = true; $("#send").textContent = "ส่งคำขอ";
    loadRecent();
  });
  const loadRecent = async () => {
    const { requests } = await api("/requests/mine");
    $("#recent").innerHTML = requests.length ? requests.slice(0, 4).map(reqCard).join("") : `<div class="empty"><b>ยังไม่มีคำขอ</b>คำขอที่ส่งจะแสดงสถานะที่นี่</div>`;
    wireCancel($("#recent"), loadRecent);
  };
  loadRecent();
  f.cases.focus();
}

const STEPS = ["ส่งคำขอ", "ห้องคลังกำลังค้น", "ส่งของแล้ว", "คืนแล้ว"];
const STEP_OF = { new: 1, picking: 2, sent: 3, partial: 3, returned: 4, not_found: 2, cancelled: 1 };
const REQ_LABEL = { new: "รอห้องคลัง", picking: "กำลังค้น", sent: "ส่งแล้ว", partial: "ส่งบางเคส", returned: "คืนครบแล้ว", not_found: "ไม่พบของ", cancelled: "ยกเลิก", history: "ประวัติจาก Google Form" };
function reqCard(r) {
  const n = STEP_OF[r.status];
  const stop = r.status === "not_found" || r.status === "cancelled";
  const track = r.status === "history" ? "" : `<div class="track">${STEPS.map((s, i) => `<span class="${i < n ? "done" : ""} ${stop && i === n - 1 ? "stop" : ""}">${s}</span>`).join("")}</div>`;
  return `<div class="req"><div class="row row--between"><b>#${r.id} · ${thTime(r.submitted_at)}</b><span class="pill ${stop ? "pill--late" : r.status === "history" ? "pill--plain" : "pill--in"}">${REQ_LABEL[r.status]}</span></div>
    <div class="req__cases">${(r.cases.length ? r.cases : [r.cases_raw]).map((c) => `<span class="blk mono">${esc(c)}</span>`).join("")}</div>
    <div class="small">${esc([r.material, r.deliver_to, r.purpose].filter(Boolean).join(" · "))}</div>
    ${r.staff_note ? `<div class="notice">ห้องคลัง: ${esc(r.staff_note)}</div>` : ""}${track}
    ${r.status === "new" && r.origin === "web" ? `<button class="btn btn--ghost" data-cancel="${r.id}" type="button">ยกเลิกคำขอ</button>` : ""}</div>`;
}
function wireCancel(root, reload) {
  $$("[data-cancel]", root).forEach((b) => (b.onclick = guard(async () => { await api(`/requests/${b.dataset.cancel}/cancel`, { method: "POST" }); toast("ยกเลิกคำขอแล้ว"); reload(); })));
}

async function pageMine(view) {
  const { requests, loans } = await api("/requests/mine");
  const open = loans.filter((l) => l.status === "out");
  view.innerHTML = `
  <div class="head"><div><h1>คำขอของฉัน</h1><p>สถานะทุกคำขอ และของที่ยืมอยู่พร้อมวันกำหนดคืน</p></div><a class="btn btn--primary" href="#request">ขอเบิกใหม่</a></div>
  <div class="split">
    <div class="card card--flush"><div class="card__head"><h3>คำขอ (${requests.length})</h3></div><div id="reqs">${requests.length ? requests.map(reqCard).join("") : `<div class="empty"><b>ยังไม่มีคำขอ</b></div>`}</div></div>
    <div class="card card--flush"><div class="card__head"><h3>ของที่ยืมอยู่ (${open.length})</h3></div>
      ${open.length ? `<div class="table-wrap"><table><thead><tr><th>เลข Surgical</th><th>กำหนดคืน</th><th></th></tr></thead><tbody>${open.map((l) => `<tr><td class="mono">${esc(l.case_no)}</td><td>${thDate(l.due_date)}</td><td>${l.overdue ? '<span class="pill pill--late">เกินกำหนด</span>' : '<span class="pill pill--out">ยืมอยู่</span>'}</td></tr>`).join("")}</tbody></table></div>` : `<div class="empty"><b>ไม่มีของค้างคืน</b></div>`}
    </div>
  </div>`;
  wireCancel(view, () => route());
}

// ------------------------------------------------------------------ search and case detail (both roles)
async function pageSearch(view, q = "") {
  view.innerHTML = `
  <div class="head"><div><h1>ค้นหาเคส</h1><p>พิมพ์หรือสแกนเลข Surgical เต็ม (S67-05678) หรือแค่ตัวเลข (5678)${ME.role === "archivist" ? " หรือเลขโรงพยาบาลต้นทาง" : ""}</p></div></div>
  <form class="card ${ME.role === "archivist" ? "row row--between" : ""}" id="sf"><input class="scan grow" name="q" value="${esc(q)}" placeholder="S67-05678" autocomplete="off" spellcheck="false" aria-label="เลข Surgical">${ME.role === "archivist" ? photoButton("sphoto", "ค้นจากรูป") : ""}</form>
  <div id="shot" class="mt-16"></div>
  <div id="res" class="card card--flush mt-16"></div>`;
  const f = $("#sf"), res = $("#res");
  const run = async () => {
    const v = f.q.value.trim();
    if (!v) { res.innerHTML = `<div class="empty"><b>พร้อมค้นหา</b>ข้อมูลจากทะเบียนบล็อกทุกปีในระบบ</div>`; return; }
    res.innerHTML = `<div class="empty"><span class="spin"></span></div>`;
    const { results } = await api("/search?q=" + encodeURIComponent(v));
    res.innerHTML = results.length ? results.map((c) => caseRow(c)).join("") : `<div class="empty"><b>ไม่พบ ${esc(v)}</b>ตรวจเลขอีกครั้ง หรือเคสนี้อาจยังไม่ได้บันทึกในทะเบียนบล็อก</div>`;
  };
  f.onsubmit = guard(async () => { history.replaceState(null, "", "#search/" + encodeURIComponent(f.q.value.trim())); await run(); });
  f.q.addEventListener("input", debounce(run, 350));
  if ($("#sphoto")) $("#sphoto").onchange = guard(async (ev) => {
    const file = ev.target.files[0]; ev.target.value = "";
    if (!file) return;
    const r = await readPhoto(file, $("#shot"));
    const known = groupCases(r.codes).filter((c) => c.case);
    res.innerHTML = known.length ? known.map((c) => caseRow(c.case)).join("") : `<div class="empty"><b>ไม่พบเลข Surgical ในรูป</b>ถ่ายใหม่ให้ฉลากชัดขึ้น หรือสแกนทีละชิ้น</div>`;
  });
  await run();
  f.q.focus();
}

async function pageCase(view, id) {
  const c = await api("/case/" + encodeURIComponent(id));
  const full = ME.role === "archivist";
  const loans = c.loans || [];
  view.innerHTML = `
  <div class="head"><div><div class="eyebrow"><a href="#search">← ค้นหา</a></div><h1 class="mono">${esc(c.case_no)}</h1><p>${esc(stateNote(c)) || "&nbsp;"}</p></div>${pill(c.state)}</div>
  <div class="split">
    <div class="stack">
      <div class="card card--flush"><div class="card__head"><h3>เก็บอยู่ที่</h3></div>
        ${c.holdings.length ? c.holdings.map((h) => `<div class="case"><div>${addr(h, true)}</div><div class="stack">${blocks(h)}
          ${full ? `<span class="small">${h.intake_date ? "รับเข้า " + thDate(h.intake_date) + " · " : ""}${h.origin === "excel" ? "Excel: " + esc(h.src_ref) : "บันทึกผ่านเว็บ"}${h.outside_ref ? " · เลขต้นทาง " + esc(h.outside_ref) : ""}</span>` : ""}</div></div>`).join("")
          : `<div class="empty"><b>ไม่มีในทะเบียนบล็อก</b>ยังไม่มีการบันทึกเคสนี้ในไฟล์บล็อก</div>`}
      </div>
      ${full ? `<div class="card fields" id="lendf"><h3>บันทึกยืมออก</h3>${lendFields()}<button class="btn btn--primary">บันทึกยืมออก</button></div>` : ""}
    </div>
    <div class="stack">
      <div class="card card--flush"><div class="card__head"><h3>การยืม</h3></div>${loans.length ? loanTable(loans, full) : `<div class="empty">ไม่มีประวัติการยืม</div>`}</div>
      ${full ? `<div class="card card--flush"><div class="card__head"><h3>คำขอที่เกี่ยวกับเคสนี้</h3></div>${c.requests.length ? `<div class="table-wrap"><table><tbody>${c.requests.map((r) => `<tr><td>${thTime(r.submitted_at)}</td><td>${esc(r.requester)}</td><td class="small">${esc(r.purpose || "")}</td><td><span class="pill pill--plain">${REQ_LABEL[r.status]}</span></td></tr>`).join("")}</tbody></table></div>` : `<div class="empty">ไม่มีคำขอ</div>`}</div>` : ""}
    </div>
  </div>`;
  if (full) {
    wireLoanActions(view, () => pageCase(view, id));
    const lf = $("#lendf");
    wireOther(lf);
    lf.querySelector(".btn--primary").onclick = guard(async () => {
      await api("/loans", { method: "POST", body: lendBody(lf, c.case_no) });
      toast("บันทึกยืมออกแล้ว"); pageCase(view, id);
    });
  }
}

// ------------------------------------------------------------------ archivist: loans
const DEST = ["รักษาต่อ", "Out lab", "วิจัย", "Acro", "Control IHC"];
function lendFields() {
  return `<div class="stack"><b class="small">ไปที่</b>${chips("dest", DEST)}</div>
    <div class="fields fields--2"><label>บล็อก/สไลด์ที่ยืม<input name="items" value="ALL" maxlength="200"></label>
    <label>ชนิด<select name="material"><option value="block">บล็อก</option><option value="block+slide">บล็อก + สไลด์</option><option value="slide">สไลด์</option></select></label>
    <label>ผู้ยืม / ผู้รับ<input name="borrower" maxlength="200"></label><label>กำหนดคืน<input name="due" type="date" value="${isoIn(14)}"></label></div>`;
}
const lendBody = (f, case_no) => ({ case_no, items: f.querySelector("[name=items]").value, material: f.querySelector("[name=material]").value,
  destination: chipValue(f, "dest") || "อื่นๆ", borrower: f.querySelector("[name=borrower]").value, due_date: f.querySelector("[name=due]").value || null });

function loanTable(loans, actions, showCase = false) {
  return `<div class="table-wrap"><table><thead><tr>${showCase ? "<th>เลข Surgical</th>" : ""}<th>ไปที่ / ผู้ยืม</th><th>ยืม</th><th>กำหนดคืน</th><th>สถานะ</th>${actions ? "<th></th>" : ""}</tr></thead><tbody>
  ${loans.map((l) => `<tr>${showCase ? `<td><a class="mono" href="#case/${esc(l.case_no)}">${esc(l.case_no)}</a></td>` : ""}
    <td>${esc(l.destination || "—")}${l.borrower ? `<div class="small">${esc(l.borrower)}</div>` : ""}${l.items && l.items !== "ALL" ? `<div class="small">${esc(l.items)}</div>` : ""}${l.note ? `<div class="small">${esc(l.note)}</div>` : ""}</td>
    <td>${thDate(l.out_date)}</td><td>${thDate(l.due_date)}</td>
    <td>${l.status === "returned" ? `<span class="pill pill--in">คืน ${thDate(l.returned_date)}</span>` : l.status === "unknown" ? `<span class="pill pill--check">ไม่มีบันทึกคืน</span>` : l.overdue ? `<span class="pill pill--late">เกินกำหนด</span>` : `<span class="pill pill--out">ยืมอยู่</span>`}
      ${l.origin === "excel" && l.src_ref ? `<div class="small">Excel: ${esc(l.src_ref)}</div>` : ""}</td>
    ${actions ? `<td><div class="row">${l.status !== "returned" ? `<button class="btn" data-loan="${l.id}" data-act="return" type="button">คืนแล้ว</button>` : ""}${l.status === "unknown" ? `<button class="btn btn--ghost" data-loan="${l.id}" data-act="still_out" type="button">ยังไม่คืน</button>` : ""}</div></td>` : ""}</tr>`).join("")}
  </tbody></table></div>`;
}
function wireLoanActions(root, reload) {
  $$("[data-loan]", root).forEach((b) => (b.onclick = guard(async () => {
    await api("/loans/" + b.dataset.loan, { method: "POST", body: { action: b.dataset.act, due_date: b.dataset.act === "still_out" ? isoIn(14) : null } });
    toast(b.dataset.act === "return" ? "บันทึกคืนแล้ว" : "ยืนยันว่ายังไม่คืน กำหนดคืนใหม่ 14 วัน");
    reload();
  })));
}

async function pageLoans(view, tab = "out") {
  const TABS = [["out", "ยืมอยู่"], ["overdue", "เกินกำหนด"], ["unknown", "ไม่มีบันทึกคืน (จาก Excel)"]];
  view.innerHTML = `
  <div class="head"><div><h1>ของที่ยืมออก</h1><p>ทุกอย่างที่ออกจากห้องคลัง เรียงตามวันกำหนดคืน รายการจาก Excel ที่ไม่มีวันคืนให้ตรวจแล้วกดยืนยันทีละรายการ</p></div></div>
  <div class="tabs" role="tablist">${TABS.map(([k, t]) => `<button role="tab" aria-selected="${k === tab}" data-tab="${k}">${t}</button>`).join("")}</div>
  <div class="card card--flush" id="lt"><div class="empty"><span class="spin"></span></div></div>`;
  $$("[data-tab]", view).forEach((b) => (b.onclick = () => { history.replaceState(null, "", "#loans/" + b.dataset.tab); pageLoans(view, b.dataset.tab); }));
  const { loans } = await api("/loans?status=" + tab);
  $("#lt").innerHTML = loans.length ? loanTable(loans, true, true) : `<div class="empty"><b>ไม่มีรายการ</b></div>`;
  wireLoanActions(view, () => pageLoans(view, tab));
}

// ------------------------------------------------------------------ archivist: today (queue + pick route)
const picked = new Set(JSON.parse(sessionStorage.getItem("picked") || "[]"));
const savePicked = () => sessionStorage.setItem("picked", JSON.stringify([...picked]));

async function pageToday(view) {
  const [o, q] = await Promise.all([api("/overview"), api("/queue")]);
  const stat = (n, t, href, cls = "") => `<a class="stat ${n && cls ? "stat--" + cls : ""}" href="${href}"><b>${n.toLocaleString("th-TH")}</b><span>${t}</span></a>`;
  view.innerHTML = `
  <div class="head"><div><div class="eyebrow">${new Date().toLocaleDateString("th-TH", { weekday: "long", day: "numeric", month: "long" })}</div><h1>งานวันนี้</h1>
    <p>คำขอที่รอ รวมเป็นเส้นทางเดินหยิบเดียว เรียงตามชุดและเลขกล่อง หยิบครบแล้วกดส่งที่คำขอ</p></div></div>
  <div class="stats">${stat(o.open_requests, "คำขอรอดำเนินการ", "#today", "warn")}${stat(o.overdue, "เกินกำหนดคืน", "#loans/overdue", "bad")}${stat(o.out, "ยืมอยู่ทั้งหมด", "#loans/out")}${stat(o.unknown, "รายการ Excel รอตรวจการคืน", "#loans/unknown")}</div>
  <div class="split">
    <div class="card card--flush"><div class="card__head"><h3>เส้นทางหยิบ</h3><span class="small">${q.route.length} จุด</span></div>
      <div class="route">${q.route.length ? q.route.map(stopHtml).join("") : `<div class="empty"><b>ไม่มีของต้องหยิบ</b>คำขอใหม่จะขึ้นที่นี่ทันที</div>`}</div></div>
    <div class="card card--flush"><div class="card__head"><h3>คำขอ (${q.requests.length})</h3></div>
      <div>${q.requests.length ? q.requests.map(queueCard).join("") : `<div class="empty"><b>ไม่มีคำขอค้าง</b></div>`}</div></div>
  </div>
  <div class="split mt-20">
    <div class="card"><h3>คำขอต่อเดือน (12 เดือนล่าสุด)</h3><div class="bars" id="bars">${o.months.map((m) => `<div class="bar"><b>${m.n}</b><i data-h="${m.n}"></i><span>${thDate(m.month + "-01", { day: undefined, year: undefined })}</span></div>`).join("")}</div></div>
    <div class="card"><h3>จุดประสงค์ที่ขอบ่อย</h3><div class="stack mt-12">${o.purposes.map((p) => `<div class="hbar"><span>${esc(p.purpose)}</span><i data-w="${p.n}"></i><b>${p.n}</b></div>`).join("")}</div>
      <p class="small mt-12">${o.cases.toLocaleString("th-TH")} เคส · ${o.holdings.toLocaleString("th-TH")} รายการในทะเบียน · นำเข้าล่าสุด ${o.last_import ? thTime(o.last_import) : "ยังไม่เคย"}</p></div>
  </div>`;
  // sizes set through the DOM, never inline style attributes (the page's security policy forbids them)
  const maxH = Math.max(1, ...o.months.map((m) => m.n)), maxW = Math.max(1, ...o.purposes.map((p) => p.n));
  $$("[data-h]", view).forEach((i) => (i.style.height = (100 * i.dataset.h) / maxH + "%"));
  $$("[data-w]", view).forEach((i) => (i.style.width = (100 * i.dataset.w) / maxW + "%"));

  $$(".pick input", view).forEach((cb) => cb.addEventListener("change", () => {
    cb.checked ? picked.add(cb.value) : picked.delete(cb.value); savePicked();
    cb.closest(".pick").classList.toggle("pick--done", cb.checked);
    const stop = cb.closest(".stop");
    stop.classList.toggle("stop--done", $$("input", stop).every((x) => x.checked));
  }));
  $$("[data-act]", view).forEach((b) => (b.onclick = guard(async () => {
    const card = b.closest("[data-req]"), rid = card.dataset.req, act = b.dataset.act;
    const sent = $$("input[data-case]:checked", card).map((x) => x.dataset.case);
    const body = { status: act, staff_note: card.querySelector("[name=note]").value, due_date: card.querySelector("[name=due]").value || null };
    if (act === "sent") body.sent_cases = sent;
    if (act === "sent" && !sent.length) throw new Error("เลือกเคสที่ส่งอย่างน้อย 1 เคส หรือกด 'ไม่พบ'");
    if (act === "not_found" && !body.staff_note) { card.querySelector("[name=note]").focus(); throw new Error("ใส่หมายเหตุให้ผู้ขอทราบก่อน เช่น 'ไม่พบในกล่อง ตรวจชั้นสไลด์แล้ว'"); }
    const r = await api(`/requests/${rid}/status`, { method: "POST", body });
    toast({ picking: "กำลังค้น: ผู้ขอเห็นสถานะนี้แล้ว", sent: "ส่งครบแล้ว", partial: "ส่งบางเคสแล้ว", not_found: "แจ้งผู้ขอว่าไม่พบแล้ว" }[r.status] || "บันทึกแล้ว");
    route();
  })));
}

function stopHtml(s) {
  const done = s.items.every((i) => picked.has(i.request_id + "|" + i.case_no));
  return `<div class="stop ${done ? "stop--done" : ""} ${s.box == null ? "stop--none" : ""}"><span class="stop__no"></span><div>
    <div class="row">${s.box != null ? addr(s) : `<b>${esc(s.collection)}</b>`}</div>
    ${s.items.map((i) => { const k = i.request_id + "|" + i.case_no; return `<label class="pick ${picked.has(k) ? "pick--done" : ""}"><input type="checkbox" value="${esc(k)}" ${picked.has(k) ? "checked" : ""}>
      <span class="mono">${esc(i.case_no)}</span><span class="small">${esc(i.blocks_raw || "")} · #${i.request_id} ${esc(i.requester)} · ${esc(i.material || "")}</span>${i.state !== "in" ? pill(i.state) : ""}</label>`; }).join("")}
  </div></div>`;
}

function queueCard(r) {
  return `<div class="req" data-req="${r.id}"><div class="row row--between"><b>#${r.id} ${esc(r.requester)}</b><span class="small">${thTime(r.submitted_at)}</span></div>
    <div class="small">${esc([r.material, r.deliver_to, r.purpose].filter(Boolean).join(" · "))}</div>${r.note ? `<div class="notice">${esc(r.note)}</div>` : ""}
    <div class="stack my-10">${r.cases.map((c) => `<label class="pick"><input type="checkbox" data-case="${esc(c.case_no)}" ${c.state === "in" || c.state === "check" ? "checked" : ""}>
      <span class="mono">${esc(c.case_no)}</span>${c.holdings.map((h) => addr(h)).join("")}${pill(c.state)}</label>`).join("")}</div>
    <div class="fields fields--2"><label>กำหนดคืน<input type="date" name="due" value="${isoIn(14)}"></label><label>หมายเหตุถึงผู้ขอ<input name="note" maxlength="500" placeholder="ไม่บังคับ"></label></div>
    <div class="row mt-12">${r.status === "new" ? `<button class="btn" data-act="picking" type="button">เริ่มค้น</button>` : `<span class="pill pill--check">กำลังค้น</span>`}
      <button class="btn btn--primary" data-act="sent" type="button">ส่งเคสที่เลือก</button><button class="btn btn--danger" data-act="not_found" type="button">ไม่พบ</button></div></div>`;
}

// ------------------------------------------------------------------ archivist: return desk
const returnedNow = [];
async function pageReturn(view) {
  view.innerHTML = `
  <div class="head"><div><h1>รับคืน</h1><p>สแกนหรือพิมพ์เลข Surgical ของที่ส่งคืน ระบบปิดรายการยืมและบอกกล่องที่ต้องใส่กลับ</p></div></div>
  <div class="split">
    <div class="stack"><form class="card" id="rf"><label>เลข Surgical<input class="scan" name="c" placeholder="สแกนที่นี่" autocomplete="off" spellcheck="false"></label></form>
      <div class="card stack"><div class="row row--between"><div><h3>คืนหลายชิ้นจากรูปเดียว</h3><p class="small">วางสไลด์หรือบล็อก 1-10 ชิ้นให้เห็นฉลาก แล้วถ่ายรูป</p></div>${photoButton("rphoto", "ถ่ายรูป / เลือกรูป")}</div><div id="rshot"></div></div>
      <div id="ans"></div></div>
    <div class="card card--flush"><div class="card__head"><h3>คืนในรอบนี้ (<span id="dn">${returnedNow.length}</span>)</h3></div><div id="done">${returnedNow.length ? returnedNow.map((c) => caseRow(c)).join("") : `<div class="empty">ยังไม่มี</div>`}</div></div>
  </div>`;
  const f = $("#rf");
  f.onsubmit = guard(async () => {
    const v = f.c.value.trim(); if (!v) return;
    const r = await api("/return", { method: "POST", body: { case_no: v } });
    const h = r.case.holdings;
    const where = h.length ? h.map((x) => addr(x, true)).join("") : `<b>ไม่มีตำแหน่งในทะเบียนบล็อก</b>`;
    const cls = r.closed ? (r.late ? "answer--warn" : "") : "answer--bad";
    const title = r.closed ? `คืนแล้ว ${r.case.case_no}${r.late ? " · คืนช้ากว่ากำหนด" : ""}` : `${r.case.case_no} ไม่มีรายการยืมค้าง`;
    $("#ans").innerHTML = `<div class="answer ${cls}"><h2>${esc(title)}</h2><div class="small">ใส่กลับที่</div><div class="row">${where}</div>${h[0] ? blocks(h[0]) : ""}
      ${r.closed ? "" : `<p class="small">ตรวจว่าสแกนถูกเคสไหม หรือของชิ้นนี้อาจไม่ได้บันทึกยืมไว้</p>`}</div>`;
    if (r.closed) { returnedNow.unshift(r.case); $("#done").innerHTML = returnedNow.map((c) => caseRow(c)).join(""); $("#dn").textContent = returnedNow.length; }
    f.c.value = ""; f.c.focus();
  });
  $("#rphoto").onchange = guard(async (ev) => {
    const file = ev.target.files[0]; ev.target.value = "";
    if (!file) return;
    const host = $("#rshot");
    const r = await readPhoto(file, host);
    const open = (c) => c.case && (c.case.state === "out" || c.case.state === "check");
    const list = document.createElement("form");
    list.className = "stack";
    const groups = groupCases(r.codes);
    list.innerHTML = `${groups.map((c) => `<label class="pickrow"><input type="checkbox" name="pick" value="${esc(c.case_no || "")}" ${open(c) ? "checked" : ""} ${c.case_no ? "" : "disabled"}>
        <span class="mono">${esc(c.case_no || c.text)}</span>${c.case ? pill(c.case.state) : `<span class="small">ไม่ใช่เลข Surgical</span>`}${itemList(c.items)}
        ${c.case && !open(c) ? `<span class="small">ไม่มีรายการยืมค้าง</span>` : ""}</label>`).join("")}
      ${r.unread.map((u) => `<label class="pickrow"><span class="num num--bad">?${u.n}</span><input class="scan grow" name="fix" placeholder="สแกนหรือพิมพ์เลขชิ้นที่ ?${u.n}" autocomplete="off" spellcheck="false"></label>`).join("")}
      ${groups.length || r.unread.length ? `<button class="btn btn--primary btn--lg">คืนเคสที่เลือก</button>` : ""}`;
    host.append(list);
    list.onsubmit = guard(async () => {
      const cases = [...$$("input[name=pick]:checked", list).map((x) => x.value), ...$$("input[name=fix]", list).map((x) => x.value.trim())].filter(Boolean);
      if (!cases.length) throw new Error("ยังไม่ได้เลือกรายการ");
      const done = [];
      for (const c of cases) {
        const res = await api("/return", { method: "POST", body: { case_no: c } });
        if (res.closed) { done.push(res); returnedNow.unshift(res.case); }
      }
      // group by box so the walk back to the shelves is one pass
      const byBox = {};
      for (const d of done) for (const h of d.case.holdings.length ? d.case.holdings : [{ collection: "ไม่มีตำแหน่ง", box: "" }]) (byBox[`${h.collection}|${h.box}`] ||= { h, cases: [] }).cases.push(d.case.case_no + (d.late ? " (ช้า)" : ""));
      $("#ans").innerHTML = `<div class="answer"><h2>คืนแล้ว ${done.length} จาก ${cases.length} เคส</h2><div class="small">ใส่กลับตามกล่อง</div>
        ${Object.values(byBox).map((g) => `<div class="row">${addr(g.h)}<span class="mono">${g.cases.map(esc).join(", ")}</span></div>`).join("")}
        ${done.length < cases.length ? `<p class="small">รายการที่ไม่ได้ปิด: ไม่มีรายการยืมค้างในระบบ ตรวจว่าเลขถูกไหม</p>` : ""}</div>`;
      $("#done").innerHTML = returnedNow.map((c) => caseRow(c)).join(""); $("#dn").textContent = returnedNow.length;
      host.innerHTML = "";
    });
  });
  f.c.focus();
}

// ------------------------------------------------------------------ archivist: intake
const addedNow = [];
async function pageIntake(view) {
  const { collections } = await api("/collections");
  const inner = collections.filter((c) => c.collection.includes("ภายใน")).pop() || collections[collections.length - 1];
  view.innerHTML = `
  <div class="head"><div><h1>รับเข้าคลัง</h1><p>บันทึกบล็อกที่เข้ากล่องใหม่ แทนการพิมพ์ลง Excel สแกนเลข Surgical แล้วกด Enter ได้ทันที</p></div></div>
  <div class="split">
    <form class="card fields" id="inf">
      <div class="fields fields--2"><label>ชุด<select name="collection">${collections.map((c) => `<option ${c === inner ? "selected" : ""}>${esc(c.collection)}</option>`).join("")}<option value="__new">+ ชุดใหม่…</option></select></label>
        <label>กล่อง<input name="box" type="number" min="1" required></label></div>
      <input name="newcoll" class="hide" placeholder="เช่น S70 ภายใน" maxlength="40">
      <div class="small" id="boxinfo"></div>
      <label>เลข Surgical<input class="scan" name="case" required placeholder="S69-02222" autocomplete="off" spellcheck="false"></label>
      <label>บล็อก <span class="hint">เช่น A1-A4,B1</span><input name="blocks" required placeholder="A1" autocomplete="off" spellcheck="false" autocapitalize="characters"></label>
      <button class="btn btn--primary btn--lg">เพิ่มเข้ากล่อง</button>
    </form>
    <div class="card card--flush"><div class="card__head"><h3 id="boxtitle">ในกล่องนี้</h3></div><div id="boxlist"></div></div>
  </div>`;
  const f = $("#inf");
  const coll = () => (f.collection.value === "__new" ? f.newcoll.value.trim() : f.collection.value);
  const showBox = async () => {
    const c = coll(), b = +f.box.value;
    if (!c || !b) { $("#boxlist").innerHTML = ""; return; }
    const { items } = await api(`/box?collection=${encodeURIComponent(c)}&box=${b}`);
    $("#boxtitle").textContent = `${c} · กล่อง ${b} (${items.length} เคส)`;
    $("#boxlist").innerHTML = items.length ? `<div class="table-wrap"><table><tbody>${items.slice().reverse().map((i) => `<tr><td><a class="mono" href="#case/${esc(i.case_no)}">${esc(i.case_no)}</a></td><td>${esc(i.blocks_raw || "")}</td><td>${i.out ? pill("out") : ""}</td><td>${i.origin === "web" && addedNow.includes(i.id) ? `<button class="btn btn--ghost" data-undo="${i.id}" type="button">ยกเลิก</button>` : ""}</td></tr>`).join("")}</tbody></table></div>` : `<div class="empty">กล่องนี้ยังว่าง</div>`;
    $$("[data-undo]", view).forEach((u) => (u.onclick = guard(async () => { await api("/holdings/" + u.dataset.undo, { method: "DELETE" }); toast("ยกเลิกแล้ว"); showBox(); })));
  };
  const pickColl = () => {
    f.newcoll.classList.toggle("hide", f.collection.value !== "__new");
    const c = collections.find((x) => x.collection === f.collection.value);
    f.box.value = c ? c.last_box : 1;
    $("#boxinfo").textContent = c ? `กล่องล่าสุดของชุดนี้คือ ${c.last_box} มี ${c.in_last_box} เคส` : "";
    showBox();
  };
  f.collection.onchange = pickColl;
  f.box.oninput = debounce(showBox, 300);
  f.newcoll.oninput = debounce(showBox, 300);
  f.case.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); f.blocks.focus(); } });
  f.onsubmit = guard(async () => {
    const r = await api("/holdings", { method: "POST", body: { case_no: f.case.value, collection: coll(), box: +f.box.value, blocks_raw: f.blocks.value } });
    addedNow.push(r.id);
    toast(`${r.case.case_no} เข้ากล่อง ${f.box.value} แล้ว`);
    f.case.value = ""; f.blocks.value = ""; f.case.focus();
    showBox();
  });
  pickColl();
  f.case.focus();
}

// ------------------------------------------------------------------ archivist: Excel import
async function pageImport(view) {
  const { imports } = await api("/import/history");
  view.innerHTML = `
  <div class="head"><div><h1>นำเข้า / อัปเดตจาก Excel</h1><p>อัปโหลดไฟล์ทะเบียนบล็อก หรือไฟล์คำตอบ Google Form (.xlsx) ระบบแสดงก่อนว่าจะเพิ่ม เปลี่ยน หรือลบอะไร แล้วค่อยกดยืนยัน รายการที่บันทึกผ่านเว็บไม่ถูกแตะ</p></div></div>
  <div class="split split--wide">
    <div class="stack">
      <form class="card fields" id="upf"><label>ไฟล์ Excel<input type="file" name="file" accept=".xlsx" required></label><button class="btn btn--primary">ตรวจไฟล์</button></form>
      <div id="pv"></div>
    </div>
    <div class="card card--flush"><div class="card__head"><h3>ประวัติการนำเข้า</h3></div>
      ${imports.length ? `<div class="table-wrap"><table><tbody>${imports.map((i) => `<tr><td>${thTime(i.at)}<div class="small">${esc(i.filename)}</div></td><td class="small">${Object.entries(i.counts.diff || {}).map(([t, d]) => `${t}: +${d.added} ~${d.changed} −${d.removed}`).join("<br>")}</td><td><button class="btn btn--ghost" data-iss="${i.id}" type="button">ปัญหา</button></td></tr>`).join("")}</tbody></table></div>` : `<div class="empty">ยังไม่เคยนำเข้า</div>`}
    </div>
  </div>`;
  const f = $("#upf");
  f.onsubmit = guard(async () => {
    const fd = new FormData(); fd.append("file", f.file.files[0]);
    $("#pv").innerHTML = `<div class="card empty"><span class="spin"></span><p>กำลังอ่านไฟล์ (ไฟล์ทะเบียนบล็อกใช้เวลาราว 10 วินาที)</p></div>`;
    try { showPreview(await api("/import/preview", { method: "POST", form: fd })); } catch (e) { $("#pv").innerHTML = ""; throw e; }
  });
  $$("[data-iss]", view).forEach((b) => (b.onclick = guard(async () => { const { issues } = await api(`/import/${b.dataset.iss}/issues`); $("#pv").innerHTML = issueTable(issues); wireIssueFilter(); })));
}
const TABLE_TH = { holdings: "รายการในทะเบียนบล็อก", loans: "บันทึกยืมออก", requests: "คำขอเบิก" };
const LEVEL = { error: ["late", "ข้ามแถว"], warn: ["out", "ควรตรวจ"], info: ["check", "แจ้งให้ทราบ"] };
function showPreview(p) {
  const n = (k) => p.counts["issue_" + k] || 0;
  $("#pv").innerHTML = `<div class="card fields"><h3>${esc(p.filename)} · ${p.kind === "requests" ? "คำขอจาก Google Form" : "ทะเบียนบล็อก"}</h3>
    <div class="table-wrap"><table><thead><tr><th></th><th>เพิ่ม</th><th>เปลี่ยน</th><th>เหมือนเดิม</th><th>หายจากไฟล์</th></tr></thead><tbody>
      ${Object.entries(p.diff).map(([t, d]) => `<tr><td>${TABLE_TH[t]}</td><td>${d.added.toLocaleString()}</td><td>${d.changed.toLocaleString()}</td><td>${d.unchanged.toLocaleString()}</td><td>${d.removed ? `<b class="pill pill--late">${d.removed.toLocaleString()}</b>` : 0}</td></tr>`).join("")}</tbody></table></div>
    <p class="small">พบเซลล์ที่อ่านไม่ได้: ${n("error")} แถวข้าม · ${n("warn")} ควรตรวจ · ${n("info")} แจ้งให้ทราบ ระบบไม่เดาค่าแทน เก็บตามที่พิมพ์ไว้</p>
    ${Object.values(p.diff).some((d) => d.removed) ? `<div class="notice notice--bad">มีรายการที่เคยนำเข้าแต่ไม่อยู่ในไฟล์นี้ ถ้ากดยืนยัน รายการเหล่านั้นจะถูกลบออกจากระบบ ตรวจว่าเลือกไฟล์ล่าสุดถูกต้อง</div>` : ""}
    <button class="btn btn--primary btn--lg" id="apply">ยืนยันนำเข้า</button></div>${issueTable(p.issues)}`;
  wireIssueFilter();
  $("#apply").onclick = guard(async () => { const r = await api("/import/apply", { method: "POST", body: { token: p.token } }); toast("นำเข้าเรียบร้อย"); route(); return r; });
}
function issueTable(issues) {
  return `<div class="card card--flush mt-12"><div class="card__head"><h3>เซลล์ที่ต้องดู (${issues.length})</h3>
    <select id="lvl" aria-label="กรองระดับ"><option value="">ทั้งหมด</option><option value="error">ข้ามแถว</option><option value="warn">ควรตรวจ</option><option value="info">แจ้งให้ทราบ</option></select></div>
    <div class="table-wrap"><table><thead><tr><th>ระดับ</th><th>ชีต!แถว</th><th>ปัญหา</th><th>ค่าในเซลล์</th></tr></thead><tbody id="iss">
    ${issues.slice(0, 1500).map((i) => `<tr data-lvl="${i.level}"><td><span class="pill pill--${LEVEL[i.level][0]}">${LEVEL[i.level][1]}</span></td><td class="small">${esc(i.sheet)}!${i.row}</td><td>${esc(i.msg)}</td><td class="mono small">${esc(i.raw)}</td></tr>`).join("")}</tbody></table></div></div>`;
}
function wireIssueFilter() {
  const s = $("#lvl"); if (!s) return;
  s.onchange = () => $$("#iss tr").forEach((tr) => tr.classList.toggle("hide", !!s.value && tr.dataset.lvl !== s.value));
}

// ------------------------------------------------------------------ archivist: people
async function pagePeople(view, tab = "users") {
  const [{ users }, { requesters }] = await Promise.all([api("/users"), api("/requesters")]);
  view.innerHTML = `
  <div class="head"><div><h1>ผู้ใช้</h1><p>สร้างบัญชีให้แพทย์และผู้ยืม ระบบให้ลิงก์ตั้งรหัสผ่านครั้งเดียว ส่งลิงก์ให้เจ้าของบัญชีทาง LINE หรืออีเมลของโรงพยาบาล ห้องคลังไม่เห็นรหัสผ่านใคร</p></div></div>
  <div class="tabs" role="tablist"><button role="tab" aria-selected="${tab === "users"}" data-tab="users">บัญชี</button><button role="tab" aria-selected="${tab === "audit"}" data-tab="audit">บันทึกการใช้งาน</button></div>
  <div id="pt"></div>`;
  $$("[data-tab]", view).forEach((b) => (b.onclick = () => pagePeople(view, b.dataset.tab)));
  if (tab === "audit") {
    const { audit } = await api("/audit");
    $("#pt").innerHTML = `<div class="card card--flush"><div class="table-wrap"><table><thead><tr><th>เวลา (UTC)</th><th>ใคร</th><th>ทำอะไร</th><th>รายละเอียด</th></tr></thead><tbody>${audit.map((a) => `<tr><td class="small">${esc(a.at)}</td><td>${esc(a.who || "—")}</td><td class="mono small">${esc(a.action)}</td><td class="small">${esc(a.detail || "")}</td></tr>`).join("")}</tbody></table></div></div>`;
    return;
  }
  $("#pt").innerHTML = `<div class="split">
    <div class="stack">
      <form class="card fields" id="uf"><h3>สร้างบัญชี</h3>
        <div class="fields fields--2"><label>ชื่อที่แสดง<input name="display_name" required maxlength="80" placeholder="อ.ตัวอย่าง"></label>
        <label>ชื่อผู้ใช้ <span class="hint">อังกฤษ/ตัวเลข</span><input name="username" required pattern="[A-Za-z0-9._\\-]{3,40}" placeholder="pattarachai" autocapitalize="none" spellcheck="false"></label></div>
        <label>ชื่อเดิมใน Google Form <span class="hint">คั่นด้วย , เพื่อให้เห็นประวัติคำขอเก่าของตัวเอง</span><input name="aliases" maxlength="400"></label>
        <label>บทบาท<select name="role"><option value="borrower">ผู้ยืม (แพทย์ / แพทย์ประจำบ้าน / นักวิจัย)</option><option value="archivist">เจ้าหน้าที่ห้องคลัง</option></select></label>
        <button class="btn btn--primary">สร้างบัญชีและลิงก์</button><div id="linkbox"></div></form>
      <div class="card card--flush"><div class="card__head"><h3>ชื่อจาก Google Form ที่ยังไม่มีบัญชี</h3><span class="small">${requesters.length} ชื่อ</span></div>
        <div class="table-wrap"><table><tbody>${requesters.slice(0, 60).map((r) => `<tr><td>${esc(r.name)}</td><td class="small">${r.requests} คำขอ · ล่าสุด ${thDate(r.last)}</td><td><button class="btn btn--ghost" data-fill="${esc(r.name)}" type="button">ใช้ชื่อนี้</button></td></tr>`).join("")}</tbody></table></div></div>
    </div>
    <div class="card card--flush"><div class="card__head"><h3>บัญชีทั้งหมด (${users.length})</h3></div><div class="table-wrap"><table><tbody>
      ${users.map((u) => `<tr><td><b>${esc(u.display_name)}</b><div class="small mono">${esc(u.username)}</div></td>
        <td><span class="pill ${u.role === "archivist" ? "pill--check" : "pill--plain"}">${u.role === "archivist" ? "ห้องคลัง" : "ผู้ยืม"}</span></td>
        <td class="small">${!u.active ? '<span class="pill pill--late">ปิดอยู่</span>' : !u.has_pw ? "รอตั้งรหัส" : "เข้าล่าสุด " + (u.last_login ? thDate(u.last_login) : "—")}</td>
        <td><div class="row"><button class="btn btn--ghost" data-link="${u.id}" type="button">ลิงก์ตั้งรหัสใหม่</button>${u.id !== ME.id ? `<button class="btn ${u.active ? "btn--danger" : ""}" data-active="${u.id}" data-on="${u.active ? 0 : 1}" type="button">${u.active ? "ปิดบัญชี" : "เปิดบัญชี"}</button>` : ""}</div></td></tr>`).join("")}
    </tbody></table></div></div></div>`;
  const f = $("#uf");
  const showLink = (link, hours) => {
    $("#linkbox").innerHTML = `<div class="notice">ส่งลิงก์นี้ให้เจ้าของบัญชี (ใช้ได้ ${hours} ชั่วโมง ครั้งเดียว)</div><div class="copy"><input readonly value="${esc(link)}" aria-label="ลิงก์ตั้งรหัสผ่าน"><button class="btn" type="button" id="cp">คัดลอก</button></div>`;
    $("#cp").onclick = () => { $("#linkbox input").select(); navigator.clipboard?.writeText(link).then(() => toast("คัดลอกแล้ว"), () => toast("กด Ctrl+C เพื่อคัดลอก")); };
  };
  $$("[data-fill]", view).forEach((b) => (b.onclick = () => { f.display_name.value = b.dataset.fill; f.aliases.value = b.dataset.fill; f.username.focus(); f.scrollIntoView({ behavior: "smooth" }); }));
  f.onsubmit = guard(async () => {
    const body = { username: f.username.value.trim(), display_name: f.display_name.value.trim(), role: f.role.value, aliases: f.aliases.value.split(",").map((s) => s.trim()).filter(Boolean) };
    const r = await api("/users", { method: "POST", body });
    await pagePeople(view);
    showLink(r.link, r.hours);
  });
  $$("[data-link]", view).forEach((b) => (b.onclick = guard(async () => { const r = await api(`/users/${b.dataset.link}/link`, { method: "POST" }); showLink(r.link, r.hours); $("#linkbox").scrollIntoView({ behavior: "smooth" }); })));
  $$("[data-active]", view).forEach((b) => (b.onclick = guard(async () => { await api(`/users/${b.dataset.active}/active`, { method: "POST", body: { active: b.dataset.on === "1" } }); pagePeople(view); })));
}

route();
