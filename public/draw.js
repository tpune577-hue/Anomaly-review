"use strict";
// Drawing on top of an image / paused video frame: pen, arrow, circle.
// Stored as { ar: width/height, t?: video time, s: [{ k: "p"|"a"|"o", c: color, p: [x,y,...] }] }
// with coordinates 0..1 relative to the media, so it lines up at any display size.

const DRAW_COLORS = ["#ff3b30", "#ffd60a", "#30d158", "#40c8ff"];
const DRAW_W = 0.006; // stroke width as a fraction of media width

function drawingSvg(d, { cls = "" } = {}) {
  if (!d || !d.s) return "";
  const H = 1000, W = Math.round(1000 * (d.ar || 16 / 9));
  const sw = (DRAW_W * W).toFixed(1);
  const parts = d.s.map(st => {
    const c = /^#[0-9a-f]{6}$/i.test(st.c) ? st.c : "#ff3b30";
    const p = (st.p || []).map((v, i) => (i % 2 ? v * H : v * W));
    const common = `stroke="${c}" stroke-width="${sw}" fill="none" stroke-linecap="round" stroke-linejoin="round"`;
    if (st.k === "o" && p.length >= 4) {
      const cx = (p[0] + p[2]) / 2, cy = (p[1] + p[3]) / 2;
      return `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${(Math.abs(p[2] - p[0]) / 2).toFixed(1)}" ry="${(Math.abs(p[3] - p[1]) / 2).toFixed(1)}" ${common}/>`;
    }
    if (st.k === "a" && p.length >= 4) {
      const [x1, y1, x2, y2] = p;
      const ang = Math.atan2(y2 - y1, x2 - x1), L = Math.max(18, sw * 4.5);
      const h1 = [x2 - L * Math.cos(ang - 0.45), y2 - L * Math.sin(ang - 0.45)];
      const h2 = [x2 - L * Math.cos(ang + 0.45), y2 - L * Math.sin(ang + 0.45)];
      return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" ${common}/>` +
        `<polyline points="${h1.map(v => v.toFixed(1))} ${x2.toFixed(1)},${y2.toFixed(1)} ${h2.map(v => v.toFixed(1))}" ${common}/>`;
    }
    const pts = [];
    for (let i = 0; i + 1 < p.length; i += 2) pts.push(`${p[i].toFixed(1)},${p[i + 1].toFixed(1)}`);
    return `<polyline points="${pts.join(" ")}" ${common}/>`;
  }).join("");
  return `<svg class="drawsvg ${cls}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">${parts}</svg>`;
}

function parseDrawing(v) {
  if (!v) return null;
  if (typeof v === "object") return v;
  try { const d = JSON.parse(v); return d && Array.isArray(d.s) && d.s.length ? d : null; } catch { return null; }
}

// Media + drawing stacked in one box. The box takes the media's aspect ratio so the overlay lines up.
function annotatedHtml(it, d, { thumb = false } = {}) {
  const src = thumb && it.type === "image" ? (it.thumb || it.media) : it.media;
  const ar = d.ar || 16 / 9;
  const media = it.type === "video"
    ? `<video src="${esc(it.media)}#t=${(+d.t || 0).toFixed(2)}" muted playsinline preload="metadata"></video>`
    : `<img src="${esc(src)}" alt="" ${thumb ? 'loading="lazy"' : ""} draggable="false">`;
  return `<div class="annot ${thumb ? "small" : ""}" style="aspect-ratio:${ar}">${media}${drawingSvg(d)}</div>`;
}

// Full-screen editor. Resolves with a drawing object, or null if cancelled.
function openDrawEditor(it, { time = 0, existing = null } = {}) {
  return new Promise(resolve => {
    const wrap = document.createElement("div");
    wrap.className = "drawer";
    wrap.innerHTML = `
      <div class="dtools">
        <div class="seg">
          <button data-tool="a" class="on" title="ลูกศร">➜ ลูกศร</button>
          <button data-tool="o" title="วงกลม">◯ วง</button>
          <button data-tool="p" title="ปากกา">✎ ปากกา</button>
        </div>
        <div class="seg">${DRAW_COLORS.map((c, i) => `<button data-color="${c}" class="sw ${i ? "" : "on"}" style="--c:${c}" title="สี"></button>`).join("")}</div>
        <div class="seg"><button data-act="undo">↶ ย้อน</button><button data-act="clear">ล้าง</button></div>
        <div class="seg"><button data-act="cancel">ยกเลิก</button><button data-act="done" class="primary">เสร็จ</button></div>
      </div>
      <div class="dstage"><div class="dbox"></div></div>
      <p class="dhint">ลากเพื่อวาด ลูกศร = จากจุดเริ่มไปจุดที่อยากให้ย้ายไป · วง = ลากกรอบรอบสิ่งที่พูดถึง</p>`;
    document.body.appendChild(wrap);
    const box = $(".dbox", wrap);
    const canvas = document.createElement("canvas");
    let ar = 16 / 9, mediaEl;

    const strokes = existing ? JSON.parse(JSON.stringify(existing.s)) : [];
    let tool = "a", color = DRAW_COLORS[0], cur = null;

    const layout = () => {
      const st = $(".dstage", wrap).getBoundingClientRect();
      let w = st.width, h = w / ar;
      if (h > st.height) { h = st.height; w = h * ar; }
      box.style.width = w + "px"; box.style.height = h + "px";
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      redraw();
    };
    const redraw = () => {
      const g = canvas.getContext("2d"), W = canvas.width, H = canvas.height;
      g.clearRect(0, 0, W, H);
      const lw = DRAW_W * W;
      for (const s of cur ? [...strokes, cur] : strokes) {
        g.strokeStyle = s.c; g.lineWidth = lw; g.lineCap = "round"; g.lineJoin = "round";
        const p = s.p.map((v, i) => (i % 2 ? v * H : v * W));
        g.beginPath();
        if (s.k === "o" && p.length >= 4) {
          g.ellipse((p[0] + p[2]) / 2, (p[1] + p[3]) / 2, Math.abs(p[2] - p[0]) / 2 || 1, Math.abs(p[3] - p[1]) / 2 || 1, 0, 0, Math.PI * 2);
        } else if (s.k === "a" && p.length >= 4) {
          const [x1, y1, x2, y2] = p, ang = Math.atan2(y2 - y1, x2 - x1), L = Math.max(18 * W / 1000, lw * 4.5);
          g.moveTo(x1, y1); g.lineTo(x2, y2);
          g.moveTo(x2 - L * Math.cos(ang - 0.45), y2 - L * Math.sin(ang - 0.45)); g.lineTo(x2, y2);
          g.lineTo(x2 - L * Math.cos(ang + 0.45), y2 - L * Math.sin(ang + 0.45));
        } else {
          for (let i = 0; i + 1 < p.length; i += 2) i ? g.lineTo(p[i], p[i + 1]) : g.moveTo(p[i], p[i + 1]);
        }
        g.stroke();
      }
    };

    if (it.type === "video") {
      mediaEl = document.createElement("video");
      mediaEl.muted = true; mediaEl.playsInline = true; mediaEl.preload = "auto";
      mediaEl.src = `${it.media}#t=${time.toFixed(2)}`;
      mediaEl.addEventListener("loadedmetadata", () => { ar = mediaEl.videoWidth / mediaEl.videoHeight || ar; mediaEl.currentTime = time; layout(); });
    } else {
      mediaEl = document.createElement("img");
      mediaEl.src = it.media; mediaEl.draggable = false;
      mediaEl.addEventListener("load", () => { ar = mediaEl.naturalWidth / mediaEl.naturalHeight || ar; layout(); });
    }
    box.append(mediaEl, canvas);
    if (existing && existing.ar) ar = existing.ar;
    layout();
    window.addEventListener("resize", layout);

    const pos = e => {
      const r = canvas.getBoundingClientRect();
      const r3 = v => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
      return [r3((e.clientX - r.left) / r.width), r3((e.clientY - r.top) / r.height)];
    };
    canvas.addEventListener("pointerdown", e => {
      canvas.setPointerCapture(e.pointerId);
      const [x, y] = pos(e);
      cur = { k: tool, c: color, p: tool === "p" ? [x, y] : [x, y, x, y] };
      redraw();
    });
    canvas.addEventListener("pointermove", e => {
      if (!cur) return;
      const [x, y] = pos(e);
      if (cur.k === "p") {
        const n = cur.p.length;
        if (Math.hypot(x - cur.p[n - 2], (y - cur.p[n - 1]) / ar) > 0.004) cur.p.push(x, y);
      } else { cur.p[2] = x; cur.p[3] = y; }
      redraw();
    });
    const up = () => {
      if (!cur) return;
      const p = cur.p, big = cur.k === "p" ? p.length > 4 : Math.hypot(p[2] - p[0], p[3] - p[1]) > 0.01;
      if (big) strokes.push(cur);
      cur = null; redraw();
    };
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);

    const close = val => { window.removeEventListener("resize", layout); wrap.remove(); resolve(val); };
    wrap.addEventListener("click", e => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.tool) { tool = b.dataset.tool; wrap.querySelectorAll("[data-tool]").forEach(x => x.classList.toggle("on", x === b)); }
      if (b.dataset.color) { color = b.dataset.color; wrap.querySelectorAll("[data-color]").forEach(x => x.classList.toggle("on", x === b)); }
      if (b.dataset.act === "undo") { strokes.pop(); redraw(); }
      if (b.dataset.act === "clear") { strokes.length = 0; redraw(); }
      if (b.dataset.act === "cancel") close(null);
      if (b.dataset.act === "done") {
        if (!strokes.length) return close({ s: [] });
        const d = { ar: Math.round(ar * 1000) / 1000, s: strokes };
        if (it.type === "video") d.t = Math.round((mediaEl.currentTime || time) * 100) / 100;
        close(d);
      }
    });
    wrap.addEventListener("keydown", e => { if (e.key === "Escape") close(null); });
  });
}
