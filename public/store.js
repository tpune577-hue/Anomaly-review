// Feedback storage. Every action is an event:
//   { id, item, camera, verdict: "approve" | "reject" | null, comment, author, at }
// The latest event per (item, author) decides that person's verdict; every comment is kept.
"use strict";

const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
};

class LocalStore {
  constructor() { this.kind = "local"; }
  label() { return this.author() ? `${this.author()} · ในเครื่อง` : "ตั้งชื่อก่อน"; }
  author() { return LS.get("ar.name", ""); }
  async load() { return LS.get("ar.events", []); }
  async add(ev) {
    const all = LS.get("ar.events", []);
    const full = { ...ev, id: "l" + Date.now() + Math.random().toString(36).slice(2, 6),
                   author: this.author() || "ไม่ระบุชื่อ", at: new Date().toISOString() };
    all.push(full);
    LS.set("ar.events", all);
    return full;
  }
  importEvents(list) {
    const all = LS.get("ar.events", []);
    const ids = new Set(all.map(e => e.id));
    let n = 0;
    for (const e of list) if (e && e.id && e.item && !ids.has(e.id)) { all.push(e); ids.add(e.id); n++; }
    LS.set("ar.events", all);
    return n;
  }
}

// Google Sheet (via an Apps Script web app, see tools/review_site/apps_script/Code.gs).
// Teammates need no account: they type their name and the team code once.
// POST uses text/plain so the browser sends it without a CORS preflight (Apps Script can't answer one).
class SheetStore {
  constructor({ url, code, name }) {
    this.kind = "sheet";
    this.url = url;
    this.code = code;
    this.name = name;
  }
  label() { return `${this.name} · ทีม`; }
  author() { return this.name; }
  async call(res) {
    if (!res.ok) throw new Error(`Sheet ${res.status}`);
    const j = await res.json();
    if (j.error) throw new Error(j.error);
    return j;
  }
  async load() {
    const u = `${this.url}${this.url.includes("?") ? "&" : "?"}key=${encodeURIComponent(this.code)}&t=${Date.now()}`;
    return (await this.call(await fetch(u))).events || [];
  }
  async add(ev) {
    const res = await fetch(this.url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ key: this.code, author: this.name, ...ev, drawing: ev.drawing ? JSON.stringify(ev.drawing) : "" }),
    });
    return (await this.call(res)).event;
  }
  async test() { await this.load(); return this.name; }
}

function makeStore() {
  const cfg = window.REVIEW_CONFIG || {};
  const url = LS.get("ar.sheetUrl", "") || cfg.sheetUrl || "";
  const mode = LS.get("ar.mode", null) || (url ? "sheet" : "local");
  if (mode === "sheet") {
    const code = LS.get("ar.code", ""), name = LS.get("ar.name", "");
    if (url && code && name) return new SheetStore({ url, code, name });
    const s = new LocalStore();
    s.needsSetup = true;
    return s;
  }
  return new LocalStore();
}
