// Trạng thái dùng chung của Trình dựng, tính toán mốc thời gian, undo/redo và tự động lưu.
import { $, api, state, store, toast } from "../core.js";

export const W = 1080;
export const H = 1920;
export const LEAD_IN = 0.35;
export const TAIL = 0.9;
export const SILENT = 2.5;
export const TEXT_TOP = 150;
export const CARD_TOP = 300;
export const SAFE_BOTTOM = 300;
export const CHARS_PER_SEC = 16;
export const WATERMARK_SPEED = { vx: 150, vy: 110 };
export const POST_COLORS = ["#2563eb", "#db2777", "#16a34a", "#ca8a04", "#9333ea", "#0891b2", "#dc2626", "#65a30d"];
export const POSITIONS = [
  "top-left", "top-center", "top-right",
  "middle-left", "middle-center", "middle-right",
  "bottom-left", "bottom-center", "bottom-right",
];
export const NO_CROP = [0, 0, 0, 0];

export const E = {
  P: null,
  tl: null,
  sel: null,
  history: [],
  postCache: {},
  pps: store.get("tlZoom", 32),
  t: 0,
  playing: false,
  t0: 0,
  wall0: 0,
  renderJobId: null,
  renderMsg: "",
  dirty: false,
  saveTimer: null,
  ttsTimer: null,
  ttsBusy: false,
  ttsCurrent: null,
  modelWarm: false,
  cropping: null,
  stageCard: null,
  drag: null,
  renderPending: false,
  openPost: null,
  hooks: {},
};

export const uid = () => Math.random().toString(16).slice(2, 10);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const round1 = (v) => Math.round(v * 10) / 10;
export const round2 = (v) => Math.round(v * 100) / 100;
export const fmtT = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export const memeInfo = (p) => state.materials.memes.find((m) => m.path === p);
export const bgInfo = (p) => state.materials.backgrounds.find((m) => m.path === p);
export const musicInfo = (p) => state.materials.music.find((m) => m.path === p);
export const sfxInfo = (p) => (state.materials.sfx || []).find((m) => m.path === p);
export const sfxName = (p) => p.split(/[\\/]/).pop().replace(/\.\w+$/, "").split("__")[0].replace(/[-_]+/g, " ");
export const musicName = (m) => m.name.replace(/[-_]\d{4,}$/, "").replace(/[-_]+/g, " ");
export const memeName = (m) =>
  (/^[a-z0-9-]+-[A-Za-z0-9]{8}$/.test(m.name) ? m.name.slice(0, -9) : m.name)
    .replace(/[-_]+/g, " ")
    .replace(/\s*green screen\s*/i, " ")
    .trim();

export const fileUrl = (kind, p) => `/api/materials/file/${kind}/${encodeURIComponent(p)}`;
export const thumbUrl = (kind, p) => `/api/materials/thumb/${kind}/${encodeURIComponent(p)}`;
export const anchored = () => [...E.P.memes, ...E.P.sfx, ...E.P.texts];

export const segSilentDefault = () => E.P?.silent ?? SILENT;
export const segVoice = (s) => s.voice || E.P.voice;
export const voiceLabel = (id) => (state.voices.find((v) => v.id === id)?.label || id).replace(/^⭐ /, "").split(" — ")[0];
export const audioKey = (s) => `${segVoice(s)}|${E.P.precision}|${s.read_text.trim()}`;
export const hasAudio = (s) => s.audio && s.audio.key === audioKey(s);
export const isCropped = (s) => (s.crop || NO_CROP).some((v) => v > 0);

export function defaults() {
  const saved = store.get("editorDefaults", {});
  if (!saved.musicV2) delete saved.musicVolume;
  return Object.assign(
    { voice: "Hải Đăng", precision: "fp32", speed: 1.1, gap: 0.35, silent: SILENT, theme: "dark", musicCat: "funny", musicVolume: 0.4 },
    saved,
  );
}

export function saveDefaults() {
  if (!E.P) return;
  store.set("editorDefaults", {
    ...defaults(),
    musicV2: true,
    voice: E.P.voice,
    precision: E.P.precision,
    speed: E.P.speed,
    gap: E.P.gap,
    silent: segSilentDefault(),
    theme: E.P.theme,
    musicVolume: E.P.music[0]?.volume ?? defaults().musicVolume,
    musicCat: (E.P.music.length && musicInfo(E.P.music[0].path)?.category) || defaults().musicCat,
  });
}

export function voiceDur(s) {
  if (!s.read_text.trim()) return null;
  return hasAudio(s) ? s.audio.duration : Math.max(1, s.read_text.trim().length / CHARS_PER_SEC);
}

export function computeTimeline() {
  const seg = {};
  let tt = LEAD_IN;
  for (const s of E.P.segments) {
    const vd = voiceDur(s);
    const voice = vd ? vd / E.P.speed : (s.silent || segSilentDefault());
    const len = voice + (s.hold || 0);
    seg[s.id] = { start: tt, end: tt + len, voice: vd ? voice : 0, est: vd != null && !hasAudio(s) };
    tt += len + E.P.gap;
  }
  const segEnd = E.P.segments.length ? tt - E.P.gap : LEAD_IN;
  const at = (a) => Math.max(0, (a?.seg && seg[a.seg] ? seg[a.seg].start : 0) + (a?.offset || 0));
  const ends = [segEnd + TAIL];

  const memes = {};
  for (const m of E.P.memes) {
    const full = memeInfo(m.path)?.duration || 3;
    const st = at(m.anchor);
    memes[m.id] = { start: st, end: st + Math.min(m.duration || full, full), full };
    ends.push(memes[m.id].end);
  }
  const sfx = {};
  for (const x of E.P.sfx) {
    const full = sfxInfo(x.path)?.duration || 1;
    const st = at(x.anchor);
    sfx[x.id] = { start: st, end: st + Math.min(x.duration || full, full), full };
    ends.push(sfx[x.id].end);
  }
  for (const x of E.P.texts) if (x.duration) ends.push(at(x.anchor) + x.duration);
  const total = Math.max(...ends);

  const texts = {};
  for (const x of E.P.texts) {
    const st = at(x.anchor);
    texts[x.id] = { start: st, end: x.duration ? Math.min(total, st + x.duration) : total };
  }
  const music = {};
  for (const m of E.P.music) {
    music[m.id] = { start: Math.min(m.start, total), end: Math.min(m.end ?? total, total) };
  }
  const shows = {};
  E.P.segments.forEach((s, i) => {
    const next = E.P.segments[i + 1];
    shows[s.id] = { start: seg[s.id].start, end: next ? seg[next.id].start : total };
  });
  return { seg, segEnd, total, memes, sfx, texts, music, shows, at };
}

export function anchorAt(time, timeline = E.tl) {
  let best = null;
  for (const s of E.P.segments) if (timeline.seg[s.id].start <= time + 1e-6) best = s;
  return best
    ? { seg: best.id, offset: round1(time - timeline.seg[best.id].start) }
    : { seg: null, offset: round1(Math.max(0, time)) };
}

export function findItem(type, id) {
  if (!E.P) return null;
  if (type === "bg") return E.P.background;
  const list = { seg: E.P.segments, meme: E.P.memes, sfx: E.P.sfx, text: E.P.texts, music: E.P.music }[type];
  return list?.find((x) => x.id === id) || null;
}

export function snapshot() {
  E.history.push(JSON.stringify(E.P));
  if (E.history.length > 80) E.history.shift();
}

export function mutate(fn, opts = {}) {
  snapshot();
  fn();
  changed(opts);
}

export function undo() {
  if (!E.history.length) return toast("Không còn gì để hoàn tác");
  E.P = JSON.parse(E.history.pop());
  if (E.sel && !findItem(E.sel.type, E.sel.id)) E.sel = null;
  changed({ posts: true });
}

export function saveSoon() {
  E.dirty = true;
  clearTimeout(E.saveTimer);
  E.saveTimer = setTimeout(saveNow, 600);
  $("#saveStatus").textContent = "● Chưa lưu";
}

export async function saveNow() {
  clearTimeout(E.saveTimer);
  if (!E.P || !E.dirty) return;
  E.dirty = false;
  const proj = E.P;
  try {
    const r = await api(`/api/projects/${proj.id}`, { method: "POST", body: proj });
    if (!r.saved && E.P === proj) {
      return E.hooks.closeProject?.("Dự án này đã xuất video nên không còn trong danh sách dở");
    }
    if (E.P === proj) {
      $("#saveStatus").textContent = `✓ Đã lưu ${new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}`;
    }
  } catch {
    E.dirty = true;
    $("#saveStatus").textContent = "⚠ Lưu lỗi — sẽ thử lại";
    E.saveTimer = setTimeout(saveNow, 5000);
  }
}

export function flushOnLeave() {
  if (E.P && E.dirty) {
    navigator.sendBeacon(`/api/projects/${E.P.id}`, JSON.stringify(E.P));
    E.dirty = false;
  }
}

export function changed(opts = {}) {
  if (!E.P) return;
  E.tl = computeTimeline();
  E.t = Math.min(E.t, E.tl.total);
  saveSoon();
  E.hooks.renderTimeline?.();
  if (!opts.keepInspector) E.hooks.renderInspector?.();
  if (opts.posts) E.hooks.renderPosts?.();
  if (!opts.noTts) {
    clearTimeout(E.ttsTimer);
    E.ttsTimer = setTimeout(() => E.hooks.runTts?.(), 900);
  }
  E.hooks.updateTtsStatus?.();
  E.hooks.syncMedia?.();
  E.hooks.draw?.();
}
