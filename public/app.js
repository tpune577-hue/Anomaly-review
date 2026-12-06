"use strict";

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const VERDICT = { approve: "ผ่าน", reject: "ไม่ผ่าน" };
const LETTERS = ["A", "B", "C", "D"];
const isPick = v => typeof v === "string" && v.startsWith("pick:");
const vLabel = v => (isPick(v) ? "เลือก " + v.slice(5) : VERDICT[v] || "");
const vMark = v => (v === "approve" ? "✓" : v === "reject" ? "✕" : "★");
const vClass = v => (isPick(v) ? "pick" : v);

const state = {
  manifest: null,
  store: null,
  events: [],
  byItem: new Map(),   // key -> { events: [], verdicts: Map(author -> verdict) }
  deck: null,          // { cam, list, index, onlyTodo }
  filter: { cam: "all", status: "all", q: "" },
  showApproved: LS.get("ar.showApproved", false), // approved items are hidden unless this is on
  pending: null,       // { key, drawing } drawn on the current card, sent with the next verdict/comment
};

// ---------- data ----------
function index() {
  state.byItem = new Map();
  const sorted = [...state.events].sort((a, b) => String(a.at).localeCompare(String(b.at)));
  for (const e of sorted) {
    if (e.drawing && typeof e.drawing === "string") e.drawing = parseDrawing(e.drawing);
    let r = state.byItem.get(e.item);
    if (!r) state.byItem.set(e.item, r = { events: [], verdicts: new Map() });
    r.events.push(e);
    const v = e.choice ? "pick:" + e.choice : e.verdict;
    if (v) r.verdicts.set(e.author, v);
  }
}
function rec(key) { return state.byItem.get(key) || { events: [], verdicts: new Map() }; }
function tally(key) {
  let a = 0, r = 0;
  const picks = {};
  for (const v of rec(key).verdicts.values()) {
    if (v === "approve") a++; else if (v === "reject") r++; else if (isPick(v)) picks[v.slice(5)] = (picks[v.slice(5)] || 0) + 1;
  }
  return { a, r, picks, p: Object.values(picks).reduce((x, y) => x + y, 0) };
}
function myVerdict(key) { return rec(key).verdicts.get(state.store.author()) || null; }
function status(key) {
  const { a, r, p } = tally(key);
  if (!a && !r && !p) return "none";
  if (!a && !r) return "chosen";
  if (a && r) return "split";
  return a ? "approve" : "reject";
}
function camById(id) { return state.manifest.cameras.find(c => c.id === id); }
function itemByKey(key) {
  for (const c of state.manifest.cameras) { const it = c.items.find(i => i.key === key); if (it) return [c, it]; }
  return [null, null];
}

async function refresh(quiet) {
  try {
    state.events = await state.store.load();
    index();
    return true;
  } catch (e) {
    if (!quiet) toast("โหลดความเห็นไม่ได้: " + e.message, true);
    return false;
  }
}

// ---------- small UI helpers ----------
let toastTimer;
function toast(msg, bad) {
  const t = $("#toast");
  t.textContent = msg; t.className = "toast" + (bad ? " bad" : ""); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), bad ? 6000 : 2200);
}
function fmtTime(iso) {
  const d = new Date(iso); if (isNaN(d)) return "";
  return d.toLocaleString("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
function mediaHtml(it, { thumb = false, controls = true } = {}) {
  if (it.type === "video") {
    return thumb
      ? `<video class="lazyvid" data-src="${esc(it.media)}#t=0.5" muted playsinline preload="none"></video><span class="vbadge">▶ วิดีโอ</span>`
      : `<video src="${esc(it.media)}" ${controls ? "controls" : ""} loop muted playsinline autoplay preload="auto"></video>`;
  }
  return `<img src="${esc(thumb ? (it.thumb || it.media) : it.media)}" alt="${esc(it.file)}" ${thumb ? 'loading="lazy"' : ""} draggable="false">`;
}
function lazyVideos(root) {
  const vids = root.querySelectorAll("video.lazyvid");
  const io = new IntersectionObserver(entries => {
    for (const en of entries) if (en.isIntersecting) {
      const v = en.target; v.src = v.dataset.src; v.preload = "metadata"; io.unobserve(v);
    }
  }, { rootMargin: "300px" });
  vids.forEach(v => io.observe(v));
}
function itemTitle(it) {
  return `${it.anomaly ? `<b>${esc(it.anomaly)}</b> ` : ""}${it.title ? esc(it.title) + " · " : ""}<span class="lbl">${esc(it.label)}</span>`;
}
function thread(key, { compact = false } = {}) {
  const r = rec(key);
  const verdictChips = [...r.verdicts.entries()].map(([who, v]) =>
    `<span class="chip ${vClass(v)}">${vMark(v)} ${isPick(v) ? esc(who) + " เลือก " + esc(v.slice(5)) : esc(who)}</span>`).join("");
  const [, it] = itemByKey(key);
  const comments = r.events.filter(e => e.comment || e.drawing || e.choice).map(e =>
    `<li><span class="who-n">${esc(e.author)}</span>${e.verdict ? `<span class="mini ${e.verdict}">${VERDICT[e.verdict]}</span>` : e.choice ? `<span class="mini pick">เลือก ${esc(e.choice)}</span>` : ""}<span class="when">${fmtTime(e.at)}</span>${e.comment ? `<div class="ctext">${esc(e.comment)}</div>` : ""}${e.drawing && it ? `<button class="drawthumb" data-ev="${esc(e.id)}" title="ดูรูปวาดขนาดใหญ่">${annotatedHtml(it, e.drawing, { thumb: true })}</button>` : ""}</li>`).join("");
  if (!verdictChips && !comments) return compact ? `<div class="thread none">ยังไม่มีใครรีวิว</div>` : "";
  return `<div class="thread">${verdictChips ? `<div class="chips">${verdictChips}</div>` : ""}${comments ? `<ul class="comments">${comments}</ul>` : ""}</div>`;
}
document.addEventListener("click", e => {
  const b = e.target.closest(".drawthumb"); if (!b) return;
  e.preventDefault();
  const ev = state.events.find(x => x.id === b.dataset.ev); if (!ev) return;
  const [, it] = itemByKey(ev.item); if (!it) return;
  openLightbox(`<p class="lbcap">${esc(ev.author)} · ${esc(it.file)}${ev.comment ? " — " + esc(ev.comment) : ""}</p>${annotatedHtml(it, ev.drawing)}`);
});
function openLightbox(html) {
  const lb = $("#lightbox");
  lb.classList.remove("zoomed");
  $(".lb-body", lb).innerHTML = html;
  lb.hidden = false;
}
function closeLightbox() { const lb = $("#lightbox"); lb.hidden = true; lb.classList.remove("zoomed"); $(".lb-body").innerHTML = ""; }
$("#lightbox").addEventListener("click", e => {
  if (e.target.closest(".lb-close")) return closeLightbox();
  const img = e.target.closest(".lb-body > img");
  if (img) { $("#lightbox").classList.toggle("zoomed"); return; } // tap the picture: 100% size, scroll to look around
  if (e.target.closest(".lb-body video, .lb-body .annot, .lb-body .lbcap")) return;
  closeLightbox();
});

// ---------- views ----------
function setNav(name) {
  document.querySelectorAll("[data-nav]").forEach(a => a.classList.toggle("on", a.dataset.nav === name));
}

function viewHome() {
  setNav("home");
  const me = state.store.author();
  const cards = state.manifest.cameras.map(c => {
    const n = c.items.length;
    const mine = c.items.filter(i => rec(i.key).verdicts.has(me)).length;
    let a = 0, r = 0, none = 0, ch = 0;
    for (const i of c.items) { const s = status(i.key); s === "none" ? none++ : s === "chosen" ? ch++ : s === "reject" ? r++ : s === "approve" ? a++ : (a++, r++); }
    const cover = c.summaries[0] || c.items.find(i => i.type === "image") || c.items[0];
    return `<a class="camcard ${n ? "" : "empty"}" href="${n ? `#/cam/${c.id}` : "#/"}">
      <div class="cover">${cover ? mediaHtml(cover, { thumb: true }) : `<div class="nofile">ยังไม่มีไฟล์<br><small>วางไฟล์ใน review/${esc(c.folders[0])}/</small></div>`}<span class="camid">${esc(c.id)}</span></div>
      <div class="caminfo"><h3>${esc(c.name)}</h3>
        <div class="bar"><span style="width:${n ? (mine / n) * 100 : 0}%"></span></div>
        <p>${n} ชิ้น · คุณรีวิวแล้ว ${mine}/${n}</p>
        <p class="tiny"><span class="ok">✓ ${a}</span> <span class="no">✕ ${r}</span> <span>ยังไม่มีใครดู ${none}</span></p>
      </div></a>`;
  }).join("");
  $("#view").innerHTML = `
    ${state.store.needsSetup ? `<div class="banner">ยังไม่ได้ใส่ชื่อ / รหัสทีม — ความเห็นจะเก็บแค่ในเครื่องนี้ ทีมจะไม่เห็น <button id="openSet">ตั้งค่า</button></div>` : ""}
    <section class="intro"><h1>เลือกกล้อง</h1><p>ปัดขวา / กด ✓ = ผ่าน · ปัดซ้าย / กด ✕ = ไม่ผ่าน · พิมพ์ความเห็นได้ทุกชิ้น</p></section>
    <section class="cams">${cards}</section>
    <p class="built">อัปเดตไฟล์ล่าสุด ${esc(state.manifest.built)}</p>`;
  const b = $("#openSet"); if (b) b.onclick = openSettings;
  lazyVideos($("#view"));
}

function viewDeck(camId, startKey) {
  setNav("home");
  const cam = camById(camId);
  if (!cam) return (location.hash = "#/");
  const onlyTodo = state.deck && state.deck.cam === camId ? state.deck.onlyTodo : false;
  const me = state.store.author();
  const list = cam.items.filter(i => (state.showApproved || status(i.key) !== "approve" || i.key === startKey) && (!onlyTodo || !rec(i.key).verdicts.has(me)));
  let idx = 0;
  if (startKey) { const k = list.findIndex(i => i.key === startKey); if (k >= 0) idx = k; }
  else if (state.deck && state.deck.cam === camId) idx = Math.min(state.deck.index, Math.max(0, list.length - 1));
  state.deck = { cam: camId, list, index: idx, onlyTodo };
  renderDeck();
}

function renderDeck() {
  const d = state.deck, cam = camById(d.cam);
  const it = d.list[d.index];
  const hiddenN = cam.items.filter(i => status(i.key) === "approve").length;
  const sums = cam.summaries.map((s, i) => `<button class="ghost" data-sum="${i}">หน้าสรุป${cam.summaries.length > 1 ? " " + (i + 1) : ""}</button>`).join("");
  let body;
  if (!it) {
    body = `<div class="done"><h2>${d.onlyTodo ? "รีวิวครบทุกชิ้นแล้ว 🎉" : d.list.length ? "ถึงชิ้นสุดท้ายแล้ว" : hiddenN ? "ไม่เหลือชิ้นที่ต้องรีวิว 🎉" : "ไม่มีไฟล์"}</h2>
      ${hiddenN && !state.showApproved ? `<p class="hint">ซ่อนชิ้นที่ผ่านแล้วไว้ ${hiddenN} ชิ้น</p>` : ""}
      ${d.list.length && !d.onlyTodo ? `<p><button class="ghost" id="bRestart">เริ่มจากชิ้นแรกอีกครั้ง</button></p>` : ""}
      <p><a href="#/all?cam=${esc(cam.id)}">ดูภาพรวมของ ${esc(cam.id)}</a></p></div>`;
  } else {
    const mv = myVerdict(it.key);
    const choose = it.mode === "choose";
    const mineTag = mv ? `<span class="mine ${vClass(mv)}">คุณ${isPick(mv) ? "" : "ให้"}: ${vLabel(mv)}</span>` : "";
    const modeTag = choose ? `<span class="modetag">รอเลือกแบบ</span>` : it.pick ? `<span class="modetag ok">แบบที่เลือกไว้: ${esc(it.pick)}</span>` : "";
    const pickRow = choose ? `<div class="picks">${LETTERS.map(L => `<button class="pickbtn ${mv === "pick:" + L ? "on" : ""}" data-pick="${L}">${L}</button>`).join("")}</div>
        <p class="pickhint">เลือกแบบที่จะเอา หรือไม่เลือกก็ได้ แล้วพิมพ์ความเห็น / วาดแล้วกด "ส่งแค่ความเห็น"</p>` : "";
    body = `
    <div class="card-wrap">
      <div class="card" id="card" data-type="${it.type}">
        <div class="stamp approve">ผ่าน</div><div class="stamp reject">ไม่ผ่าน</div>
        <div class="media">${mediaHtml(it)}<button class="expand" id="bExpand" title="ขยาย">⤢ ขยาย</button></div>
        <div class="cap">${itemTitle(it)}${modeTag}${mineTag}
          <div class="fname">${esc(it.key)}</div></div>
      </div>
    </div>
    <div class="actions">
      ${choose ? "" : `<button class="act no" id="bNo" title="ไม่ผ่าน (←)">✕</button>`}
      <div class="cbox">
        ${pickRow}
        ${hasPending(it.key) ? `<div class="pend">${annotatedHtml(it, state.pending.drawing, { thumb: true })}<span>มีรูปวาดแนบไปกับความเห็นนี้</span><button class="ghost" id="bDrawDel">ลบรูปวาด</button></div>` : ""}
        <textarea id="cmt" rows="2" placeholder="ความเห็น (ไม่บังคับ) — เช่น ขนาดใหญ่ไป, ชอบเวอร์ชันนี้"></textarea>
        <div class="row small"><button class="ghost" id="bBack">← ย้อน</button><button class="ghost" id="bDraw">✏️ วาด / วง</button><button class="ghost" id="bSay">ส่งแค่ความเห็น</button><button class="ghost" id="bSkip">ข้าม →</button></div>
      </div>
      ${choose ? "" : `<button class="act yes" id="bYes" title="ผ่าน (→)">✓</button>`}
    </div>
    <div class="others"><h4>ความเห็นทั้งหมดของชิ้นนี้</h4>${thread(it.key, { compact: true })}</div>`;
  }
  $("#view").innerHTML = `
    <div class="deckbar">
      <a href="#/" class="ghost">← กล้อง</a>
      <h2>${esc(cam.id)} ${esc(cam.name)}</h2>
      <span class="prog">${d.list.length ? d.index + 1 : 0}/${d.list.length}</span>
      <label class="todo"><input type="checkbox" id="showAppr" ${state.showApproved ? "checked" : ""}> แสดงที่ผ่านแล้ว${hiddenN ? ` (${hiddenN})` : ""}</label>
      <label class="todo"><input type="checkbox" id="onlyTodo" ${d.onlyTodo ? "checked" : ""}> เฉพาะที่ฉันยังไม่รีวิว</label>
      ${sums}
    </div>${body}`;
  $("#showAppr").onchange = e => { state.showApproved = e.target.checked; LS.set("ar.showApproved", state.showApproved); viewDeck(cam.id); };
  $("#onlyTodo").onchange = e => { state.deck.onlyTodo = e.target.checked; state.deck.index = 0; viewDeck(cam.id); };
  document.querySelectorAll("[data-sum]").forEach(b => b.onclick = () => openLightbox(mediaHtml(cam.summaries[+b.dataset.sum])));
  if (!it) { const r = $("#bRestart"); if (r) r.onclick = () => { d.index = 0; renderDeck(); }; return; }
  if ($("#bYes")) { $("#bYes").onclick = () => decide("approve"); $("#bNo").onclick = () => decide("reject"); }
  document.querySelectorAll("[data-pick]").forEach(b => b.onclick = () => decide(null, b.dataset.pick));
  $("#bSkip").onclick = () => step(1);
  $("#bBack").onclick = () => step(-1);
  $("#bSay").onclick = () => decide(null);
  $("#bDraw").onclick = async () => {
    const v = $(".card video"), keep = $("#cmt").value;
    if (v) v.pause();
    const d = await openDrawEditor(it, { time: v ? v.currentTime : 0, existing: hasPending(it.key) ? state.pending.drawing : null });
    if (d === null) return;
    state.pending = d.s.length ? { key: it.key, drawing: d } : null;
    renderDeck();
    $("#cmt").value = keep;
  };
  const del = $("#bDrawDel"); if (del) del.onclick = () => { const keep = $("#cmt").value; state.pending = null; renderDeck(); $("#cmt").value = keep; };
  const expand = () => {
    const v = $(".card video"), t = v ? v.currentTime : 0;
    if (v) v.pause();
    openLightbox(it.type === "video" ? `<video src="${esc(it.media)}#t=${t.toFixed(2)}" controls autoplay loop playsinline></video>` : `<img src="${esc(it.media)}" alt="${esc(it.file)}" draggable="false">`);
  };
  $("#bExpand").onclick = e => { e.stopPropagation(); expand(); };
  $("#card").addEventListener("dblclick", e => {
    if (it.type !== "image" || e.target.closest(".cap, button")) return;
    window.getSelection().removeAllRanges();
    expand();
  });
  if (it.mode !== "choose") enableSwipe($("#card"));
}

function hasPending(key) { return !!(state.pending && state.pending.key === key && state.pending.drawing.s.length); }

function step(n) {
  const d = state.deck;
  d.index = Math.max(0, Math.min(d.list.length, d.index + n));
  if (d.index >= d.list.length && !d.onlyTodo) d.index = d.list.length - 1;
  renderDeck();
}

let busy = false;
async function decide(verdict, choice = null) {
  if (busy) return;
  const d = state.deck, it = d.list[d.index], cam = camById(d.cam);
  if (it.mode === "choose" && verdict) return toast("ชิ้นนี้ให้เลือกแบบ A–D หรือส่งแค่ความเห็น");
  const comment = $("#cmt").value.trim();
  const drawing = hasPending(it.key) ? state.pending.drawing : null;
  if (!verdict && !choice && !comment && !drawing) return toast("พิมพ์ความเห็นหรือวาดก่อน");
  if (state.store.kind === "local" && !state.store.author()) { openSettings(); return toast("ตั้งชื่อก่อนนะ"); }
  busy = true;
  const card = $("#card");
  if (verdict) card.classList.add("fly-" + verdict);
  const advance = verdict || choice;
  try {
    const ev = await state.store.add({ item: it.key, camera: cam.id, verdict, choice, comment, drawing });
    if (drawing) state.pending = null;
    state.events.push(ev); index();
    toast(choice ? `เลือกแบบ ${choice} · ${it.anomaly || it.file}` : verdict ? `${VERDICT[verdict]} · ${it.anomaly || it.file}` : "ส่งความเห็นแล้ว");
    if (advance) {
      if (d.onlyTodo) { d.list.splice(d.index, 1); } else d.index++;
      if (!d.onlyTodo && d.index >= d.list.length) d.index = d.list.length; // shows "done"
    }
    setTimeout(renderDeck, verdict ? 180 : 0);
  } catch (e) {
    card.classList.remove("fly-approve", "fly-reject");
    toast("บันทึกไม่ได้: " + e.message, true);
  } finally { setTimeout(() => (busy = false), 200); }
}

function enableSwipe(card) {
  let x0 = null, y0 = 0, dx = 0, id = null;
  const isVideo = card.dataset.type === "video";
  card.addEventListener("pointerdown", e => {
    if (e.button !== 0) return;
    if (isVideo && e.target.tagName === "VIDEO") {
      const r = e.target.getBoundingClientRect();
      if (e.clientY > r.bottom - 56) return; // leave the video controls alone
    }
    x0 = e.clientX; y0 = e.clientY; dx = 0; id = e.pointerId; card._moved = false;
    card.setPointerCapture(id); card.classList.add("dragging");
  });
  card.addEventListener("pointermove", e => {
    if (x0 === null || e.pointerId !== id) return;
    dx = e.clientX - x0;
    const dy = e.clientY - y0;
    card.style.transform = `translate(${dx}px, ${dy * 0.15}px) rotate(${dx / 18}deg)`;
    card.style.setProperty("--a", Math.min(1, Math.abs(dx) / 120));
    card.classList.toggle("lean-approve", dx > 20);
    card.classList.toggle("lean-reject", dx < -20);
  });
  const end = e => {
    if (x0 === null || e.pointerId !== id) return;
    x0 = null; card.classList.remove("dragging"); card._moved = Math.abs(dx) > 4;
    if (Math.abs(dx) > 110) { card.style.transform = ""; decide(dx > 0 ? "approve" : "reject"); }
    else {
      card.style.transform = ""; card.classList.remove("lean-approve", "lean-reject");
      if (Math.abs(dx) < 4 && isVideo && e.target.tagName === "VIDEO") { const v = e.target; v.paused ? v.play() : v.pause(); }
    }
  };
  card.addEventListener("pointerup", end);
  card.addEventListener("pointercancel", end);
}

document.addEventListener("keydown", e => {
  if (!state.deck || !location.hash.startsWith("#/cam/") || $(".drawer") || $("#coach")) return;
  if (e.target.closest("textarea, input, dialog")) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && e.target.id === "cmt") { e.preventDefault(); decide(null); }
    return;
  }
  const cur = state.deck.list[state.deck.index];
  if (cur && cur.mode === "choose" && /^[a-d]$/i.test(e.key)) decide(null, e.key.toUpperCase());
  else if (cur && cur.mode === "choose" && (e.key === "ArrowRight" || e.key === "ArrowLeft")) step(e.key === "ArrowRight" ? 1 : -1);
  else if (e.key === "ArrowRight") decide("approve");
  else if (e.key === "ArrowLeft") decide("reject");
  else if (e.key === "ArrowDown" || e.key === "j") step(1);
  else if (e.key === "ArrowUp" || e.key === "k") step(-1);
});

function viewAll(params) {
  setNav("all");
  const f = state.filter;
  if (params.get("cam")) f.cam = params.get("cam");
  const cams = state.manifest.cameras;
  const chip = (val, label, cur, attr) => `<button class="fchip ${cur === val ? "on" : ""}" data-${attr}="${esc(val)}">${label}</button>`;
  const q = f.q.toLowerCase();
  let total = 0, hiddenApproved = 0;
  const sections = cams.filter(c => f.cam === "all" || c.id === f.cam).map(c => {
    const groups = new Map();
    for (const it of c.items) {
      const st = status(it.key);
      if (f.status !== "all" && st !== f.status) continue;
      if (f.status === "all" && !state.showApproved && st === "approve") { hiddenApproved++; continue; }
      if (q && !(`${it.key} ${it.title} ${it.label} ` + rec(it.key).events.map(e => e.comment + " " + e.author).join(" ")).toLowerCase().includes(q)) continue;
      const g = it.anomaly || "อื่นๆ";
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(it);
      total++;
    }
    if (!groups.size) return "";
    const gh = [...groups.entries()].map(([g, items]) => `
      <div class="group"><h4>${esc(g)}${items[0].title ? " · " + esc(items[0].title) : ""}</h4>
      ${items.map(it => {
        const t = tally(it.key), st = status(it.key);
        return `<div class="row-item st-${st}">
          <a class="thumb" href="#/cam/${esc(c.id)}?i=${encodeURIComponent(it.key)}" title="เปิดรีวิวชิ้นนี้">${mediaHtml(it, { thumb: true })}</a>
          <div class="rinfo"><div class="rname">${esc(it.file)}</div>
            <div class="tally">${it.mode === "choose" ? `<span class="modetag">รอเลือกแบบ</span>${LETTERS.map(L => `<span class="pickn ${t.picks[L] ? "has" : ""}">${L} ${t.picks[L] || 0}</span>`).join("")}` : `<span class="ok">✓ ${t.a}</span><span class="no">✕ ${t.r}</span>${it.pick ? `<span class="modetag ok">แบบที่เลือกไว้: ${esc(it.pick)}</span>` : ""}`}${st === "split" ? `<span class="split">เห็นไม่ตรงกัน</span>` : ""}</div>
            ${thread(it.key, { compact: true })}
          </div></div>`;
      }).join("")}</div>`).join("");
    return `<section class="camsec"><h3>${esc(c.id)} ${esc(c.name)}</h3>${gh}</section>`;
  }).join("");

  $("#view").innerHTML = `
    <section class="intro"><h1>ภาพรวม</h1><p>ทุกชิ้น ทุกกล้อง พร้อมผลโหวตและความเห็นที่ผ่านมา</p></section>
    <div class="filters">
      <div>${chip("all", "ทุกกล้อง", f.cam, "cam")}${cams.map(c => chip(c.id, `${c.id} ${esc(c.name)}`, f.cam, "cam")).join("")}</div>
      <div>${chip("all", "ทั้งหมด", f.status, "st")}${chip("approve", "ผ่าน", f.status, "st")}${chip("reject", "ไม่ผ่าน", f.status, "st")}${chip("split", "เห็นไม่ตรงกัน", f.status, "st")}${chip("chosen", "เลือกแบบแล้ว", f.status, "st")}${chip("none", "ยังไม่มีใครรีวิว", f.status, "st")}</div>
      <div class="row"><input id="q" type="search" placeholder="ค้นหา ชื่อไฟล์ / ความเห็น / คน" value="${esc(f.q)}">
        <label class="todo"><input type="checkbox" id="showAppr" ${state.showApproved ? "checked" : ""}> แสดงที่ผ่านแล้ว</label><button class="ghost" id="csv">ดาวน์โหลด CSV</button><button class="ghost" id="reload">โหลดใหม่</button></div>
    </div>
    <p class="count">${total} ชิ้น${hiddenApproved ? ` · ซ่อนที่ผ่านแล้ว ${hiddenApproved} ชิ้น` : ""}</p>
    ${sections || `<p class="empty">ไม่มีชิ้นที่ตรงกับตัวกรอง</p>`}`;
  document.querySelectorAll("[data-cam]").forEach(b => b.onclick = () => { f.cam = b.dataset.cam; history.replaceState(null, "", "#/all"); viewAll(new URLSearchParams()); });
  document.querySelectorAll("[data-st]").forEach(b => b.onclick = () => { f.status = b.dataset.st; viewAll(new URLSearchParams()); });
  const qi = $("#q");
  qi.oninput = () => { f.q = qi.value; clearTimeout(qi._t); qi._t = setTimeout(() => { viewAll(new URLSearchParams()); const n = $("#q"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
  $("#csv").onclick = downloadCsv;
  $("#showAppr").onchange = e => { state.showApproved = e.target.checked; LS.set("ar.showApproved", state.showApproved); viewAll(new URLSearchParams()); };
  $("#reload").onclick = async () => { if (await refresh()) { toast("โหลดใหม่แล้ว"); viewAll(new URLSearchParams()); } };
  lazyVideos($("#view"));
}

function downloadCsv() {
  const rows = [["camera", "anomaly", "file", "approve", "reject", "picks", "verdicts", "comments"]];
  for (const c of state.manifest.cameras) for (const it of c.items) {
    const t = tally(it.key), r = rec(it.key);
    rows.push([c.id, it.anomaly || "", it.key, t.a, t.r, Object.entries(t.picks).map(([L, n]) => `${L}:${n}`).join(" "),
      [...r.verdicts.entries()].map(([w, v]) => `${w}:${vLabel(v)}`).join("; "),
      r.events.filter(e => e.comment || e.drawing || e.choice).map(e => `${e.author}${e.choice ? " [เลือก " + e.choice + "]" : ""}: ${e.comment}${e.drawing ? " [มีรูปวาด]" : ""}`).join(" | ")]);
  }
  const csv = "﻿" + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = `anomaly-review-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
}

// ---------- settings ----------
function openSettings() {
  const dlg = $("#settings"), f = dlg.querySelector("form");
  const cfg = window.REVIEW_CONFIG || {};
  f.mode.value = state.store.kind === "sheet" || state.store.needsSetup ? "sheet" : "local";
  f.name.value = LS.get("ar.name", "");
  f.code.value = LS.get("ar.code", "");
  f.sheetUrl.value = LS.get("ar.sheetUrl", "") || cfg.sheetUrl || "";
  $("#settingsMsg").textContent = "";
  const sync = () => dlg.querySelectorAll("fieldset").forEach(fs => fs.hidden = fs.dataset.for !== f.mode.value);
  f.querySelectorAll("[name=mode]").forEach(r => r.onchange = sync); sync();
  dlg.showModal();
}
function readSettings() {
  const f = $("#settings form");
  return { mode: f.mode.value, name: f.name.value.trim(), code: f.code.value.trim(), url: f.sheetUrl.value.trim() };
}
$("#who").onclick = openSettings;
$("#testConn").onclick = async () => {
  const s = readSettings(), msg = $("#settingsMsg");
  if (s.mode !== "sheet") return (msg.textContent = "โหมดในเครื่องไม่ต้องทดสอบ");
  if (!s.name || !s.code || !s.url) return (msg.textContent = "กรอกชื่อ รหัสทีม และลิงก์ Sheet ให้ครบ");
  msg.textContent = "กำลังทดสอบ…";
  try {
    await new SheetStore(s).test();
    msg.textContent = "เชื่อมได้ ✓";
  } catch (e) { msg.textContent = "เชื่อมไม่ได้: " + e.message; }
};
$("#settings").addEventListener("close", async () => {
  if ($("#settings").returnValue !== "save") return;
  const s = readSettings();
  LS.set("ar.mode", s.mode);
  LS.set("ar.name", s.name);
  if (s.mode === "sheet") {
    LS.set("ar.code", s.code);
    const cfgUrl = (window.REVIEW_CONFIG || {}).sheetUrl || "";
    LS.set("ar.sheetUrl", s.url && s.url !== cfgUrl ? s.url : "");
  }
  state.store = makeStore();
  await boot(true);
});
$("#exportJson").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(LS.get("ar.events", []), null, 1)], { type: "application/json" }));
  a.download = `anomaly-review-${LS.get("ar.name", "me")}-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
};
$("#importJson").onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  try {
    const n = new LocalStore().importEvents(JSON.parse(await file.text()));
    $("#settingsMsg").textContent = `นำเข้า ${n} รายการ`;
    if (state.store.kind === "local") { await refresh(); route(); }
  } catch (err) { $("#settingsMsg").textContent = "ไฟล์ไม่ถูกต้อง: " + err.message; }
};

// ---------- tutorial (coach marks on the real screen) ----------
const TUT_STEPS = [
  { sel: "#card", anim: "swipeR", title: "ปัดไปขวา = ผ่าน", text: "ลากการ์ดไปทางขวา (คอม: กดลูกศรขวา) ถ้าเห็นด้วยกับภาพนี้" },
  { sel: "#card", anim: "swipeL", title: "ปัดไปซ้าย = ไม่ผ่าน", text: "ลากการ์ดไปทางซ้าย (คอม: กดลูกศรซ้าย) ถ้าภาพนี้ยังไม่ใช่" },
  { sel: ".actions", anim: "tap", title: "หรือกดปุ่มแทน", text: "กด ✕ ไม่ผ่าน / ✓ ผ่าน ได้เลย ถ้าชิ้นไหนขึ้นว่า \"รอเลือกแบบ\" จะเป็นปุ่ม A B C D ให้เลือกแบบที่จะเอาแทน" },
  { sel: ".card .media", anim: "tap2", title: "ดับเบิลคลิกที่รูป = ขยาย", text: "มือถือ: แตะสองครั้ง หรือกดปุ่ม ⤢ ขยาย มุมขวาบน กดรูปที่ขยายอีกครั้ง = ขนาดจริง เลื่อนดูรายละเอียดได้" },
  { sel: "#bDraw", anim: "tap", title: "วาด / วง บอกจุดที่จะแก้", text: "วาดลูกศร วงกลม หรือเส้น เช่น ลูกศรบอกให้ย้ายไปทางไหน (วิดีโอ: หยุดที่เฟรมที่ต้องการก่อน)" },
  { sel: "#cmt", anim: "tap", title: "พิมพ์ความเห็น", text: "ไม่บังคับ พิมพ์แล้วกดผ่าน/ไม่ผ่านพร้อมกัน หรือกด \"ส่งแค่ความเห็น\" ความเห็นของทุกคนจะขึ้นใต้การ์ด" },
  { sel: "[data-nav=all]", anim: "tap", title: "ภาพรวม", text: "ดูทุกชิ้นพร้อมผลโหวตและความเห็นของทุกคนในที่เดียว" },
  { sel: "#help", anim: "tap", title: "ดูวิธีใช้อีกครั้ง", text: "กดปุ่ม ? ตรงนี้ได้ตลอด พร้อมแล้วก็เริ่มรีวิวได้เลย" },
];

async function showTutorial(after) {
  if ($("#coach")) return;
  // the wizard points at the real card, so make sure a card is on screen
  if (!location.hash.startsWith("#/cam/")) {
    const cam = state.manifest.cameras.find(c => c.items.length);
    if (!cam) { LS.set("ar.tut", 1); return after && after(); }
    location.hash = "#/cam/" + cam.id;
    await new Promise(r => setTimeout(r, 400));
  }
  const steps = TUT_STEPS.filter(st => $(st.sel));
  let i = 0;
  const root = document.createElement("div");
  root.id = "coach"; root.className = "coach";
  root.innerHTML = `<div class="cblock"></div><div class="cspot"></div><div class="chand" hidden>👆</div>
    <div class="ctip"><div class="cstep"></div><h3></h3><p></p>
      <div class="cdots"></div>
      <div class="crow"><button id="cSkip" class="ghost">ข้าม</button><span></span><button id="cBack" class="ghost">← ก่อนหน้า</button><button id="cNext" class="primary">ถัดไป →</button></div>
    </div>`;
  document.body.appendChild(root);
  const spot = $(".cspot", root), tip = $(".ctip", root), hand = $(".chand", root);
  let clearAnim = () => {};

  const finish = () => {
    clearAnim(); window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true);
    root.remove(); LS.set("ar.tut", 1); if (after) after();
  };
  function place() {
    const st = steps[i], el = $(st.sel); if (!el) return;
    const r = el.getBoundingClientRect(), pad = 6;
    Object.assign(spot.style, { left: r.left - pad + "px", top: r.top - pad + "px", width: r.width + 2 * pad + "px", height: r.height + 2 * pad + "px" });
    const tw = Math.min(340, innerWidth - 24);
    tip.style.width = tw + "px";
    const th = tip.offsetHeight;
    let top = r.bottom + 14;
    if (top + th > innerHeight - 8) top = Math.max(8, r.top - th - 14);
    if (top < 8 || (r.top - th - 14 < 8 && r.bottom + 14 + th > innerHeight - 8)) top = Math.max(8, Math.min(innerHeight - th - 8, r.top + 12)); // no room either side: overlay on target
    tip.style.top = top + "px";
    tip.style.left = Math.max(12, Math.min(innerWidth - tw - 12, r.left + r.width / 2 - tw / 2)) + "px";
    hand.style.left = r.left + r.width / 2 - 14 + "px"; hand.style.top = r.top + r.height / 2 - 10 + "px";
  }
  function show() {
    clearAnim();
    const st = steps[i], el = $(st.sel);
    el.scrollIntoView({ block: "center", behavior: "instant" });
    $(".cstep", root).textContent = `${i + 1} / ${steps.length}`;
    $("h3", root).textContent = st.title; $("p", root).textContent = st.text;
    $(".cdots", root).innerHTML = steps.map((_, k) => `<i class="${k === i ? "on" : ""}"></i>`).join("");
    $("#cBack", root).hidden = i === 0;
    $("#cNext", root).textContent = i === steps.length - 1 ? "เริ่มรีวิว" : "ถัดไป →";
    $("#cSkip", root).hidden = i === steps.length - 1;
    hand.hidden = false; hand.className = "chand h-" + st.anim;
    const card = $("#card");
    if (card && (st.anim === "swipeR" || st.anim === "swipeL")) {
      card.classList.add("demo-" + st.anim);
      clearAnim = () => card.classList.remove("demo-swipeR", "demo-swipeL");
    } else clearAnim = () => {};
    requestAnimationFrame(place);
  }
  $("#cNext", root).onclick = () => (i < steps.length - 1 ? (i++, show()) : finish());
  $("#cBack", root).onclick = () => { if (i > 0) { i--; show(); } };
  $("#cSkip", root).onclick = finish;
  window.addEventListener("resize", place); window.addEventListener("scroll", place, true);
  show();
}
$("#help").onclick = () => showTutorial();

// ---------- routing ----------
function route() {
  const [path, qs] = location.hash.replace(/^#/, "").split("?");
  const params = new URLSearchParams(qs || "");
  const parts = path.split("/").filter(Boolean);
  if (parts[0] === "cam" && parts[1]) viewDeck(parts[1], params.get("i"));
  else if (parts[0] === "all") viewAll(params);
  else { state.deck = null; viewHome(); }
}
window.addEventListener("hashchange", () => { closeLightbox(); route(); });

async function boot(again) {
  $("#who").textContent = "…";
  const ok = await refresh();
  $("#who").textContent = (ok ? "" : "⚠ ") + state.store.label();
  $("#who").classList.toggle("warn", !ok || !!state.store.needsSetup);
  if (again) state.deck = null;
  route();
}

(async function main() {
  try {
    state.manifest = await (await fetch("manifest.json", { cache: "no-cache" })).json();
  } catch (e) {
    $("#view").innerHTML = `<p class="empty">โหลด manifest.json ไม่ได้ — รัน tools/review_site/build.py ก่อน</p>`;
    return;
  }
  state.store = makeStore();
  await boot();
  const needSetup = () => { if (state.store.needsSetup) openSettings(); };
  if (!LS.get("ar.tut", 0)) showTutorial(needSetup); else needSetup();
  // pick up teammates' new comments every 45 s (not while typing)
  setInterval(async () => {
    if (document.hidden || state.store.kind !== "sheet" || document.activeElement?.id === "cmt" || $("#settings").open) return;
    if (await refresh(true) && location.hash.startsWith("#/all")) viewAll(new URLSearchParams());
  }, 45000);
})();
