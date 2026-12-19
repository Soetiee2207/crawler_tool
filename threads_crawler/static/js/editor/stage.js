// Trình phát xem trước 9:16 (canvas + audio/video sync) và kéo/phóng/cắt thẻ trực tiếp.
import { $, api, state, toast } from "../core.js";
import {
  bgInfo, CARD_TOP, changed, clamp, E, fileUrl, findItem, fmtT, H, hasAudio,
  memeInfo, musicInfo, NO_CROP, round2, SAFE_BOTTOM, snapshot, TEXT_TOP, W, WATERMARK_SPEED,
} from "./state.js";

const HANDLE = 34;
const CROP_MIN = 0.05;
const SNAP = 14;

export const canvas = () => $("#stage");
const bgVideo = document.createElement("video");
bgVideo.muted = true;
bgVideo.playsInline = true;
bgVideo.preload = "auto";
bgVideo.addEventListener("seeked", () => draw());
bgVideo.addEventListener("loadeddata", () => draw());

const media = new Map();
const cardImgs = new Map();
const textImgs = new Map();
const off = document.createElement("canvas");
const octx = off.getContext("2d", { willReadFrequently: true });

function mediaEl(id, kind, src) {
  let el = media.get(id);
  if (el && el.dataset.src !== src) {
    el.pause();
    el = null;
  }
  if (!el) {
    el = document.createElement(kind);
    el.preload = "auto";
    el.src = src;
    el.dataset.src = src;
    if (kind === "video") {
      el.playsInline = true;
      el.addEventListener("seeked", () => draw());
      el.addEventListener("loadeddata", () => draw());
    }
    media.set(id, el);
  }
  return el;
}

const cardKey = (s) =>
  JSON.stringify([E.P.theme, s.kind, s.username, s.display_text, s.published_at, s.likes, s.replies, s.reposts, s.image_path, s.page_label, s.verified, s.avatar_path]);

function cardImg(s) {
  const key = cardKey(s);
  let c = cardImgs.get(key);
  if (!c) {
    c = { img: new Image(), ready: false };
    cardImgs.set(key, c);
    api("/api/card", { method: "POST", body: { segment: s, theme: E.P.theme } }).then((blob) => {
      c.img.onload = () => {
        c.ready = true;
        draw();
      };
      c.img.src = URL.createObjectURL(blob);
    }).catch(() => cardImgs.delete(key));
  }
  return c.ready ? c.img : null;
}

function textImg(text) {
  let c = textImgs.get(text);
  if (!c) {
    c = { img: new Image(), ready: false };
    c.img.onload = () => {
      c.ready = true;
      draw();
    };
    c.img.src = "/api/text-image?text=" + encodeURIComponent(text);
    textImgs.set(text, c);
  }
  return c.ready ? c.img : null;
}

function cardRect(s, img) {
  const k = s.scale ?? 1;
  const w = img.naturalWidth * k;
  const h = img.naturalHeight * k;
  const band = H - SAFE_BOTTOM - CARD_TOP;
  return { x: (W - w) / 2 + (s.dx || 0), y: CARD_TOP + (band - h) / 2 + (s.dy || 0), w, h };
}

function cropRect(s, r) {
  const [l, t, rr, b] = s.crop || NO_CROP;
  return { x: r.x + r.w * l, y: r.y + r.h * t, w: r.w * (1 - l - rr), h: r.h * (1 - t - b) };
}

function setScale(seg, k, nw, nh) {
  const [l, t, r, b] = seg.crop || NO_CROP;
  const ox = ((l - r) / 2) * nw;
  const oy = ((t - b) / 2) * nh;
  const old = seg.scale ?? 1;
  seg.scale = k;
  if (ox || oy) {
    seg.dx = Math.round((seg.dx || 0) - (k - old) * ox);
    seg.dy = Math.round((seg.dy || 0) - (k - old) * oy);
  }
}

export function bgTime(time) {
  const info = E.P.background && bgInfo(E.P.background.path);
  if (!info) return 0;
  const start = Math.min(E.P.background.start, Math.max(0, info.duration - E.tl.total - 0.5));
  return (start + time) % info.duration;
}

function memeBox(m) {
  const info = memeInfo(m.path) || { width: 1, height: 1 };
  const w = Math.floor((W * m.size) / 2) * 2;
  const h = Math.floor((w * info.height) / info.width / 2) * 2;
  const [row, col] = m.position.split("-");
  const x = { left: 40, center: (W - w) / 2, right: W - w - 40 }[col];
  const y = { top: 200, middle: (H - h) / 2, bottom: H - h - SAFE_BOTTOM + 40 }[row];
  return { x, y, w, h };
}

function keyOut(data, key, despillGreen) {
  const kr = parseInt(key.slice(2, 4), 16);
  const kg = parseInt(key.slice(4, 6), 16);
  const kb = parseInt(key.slice(6, 8), 16);
  const T = 115;
  const SOFT = 45;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const d = Math.sqrt((r - kr) ** 2 + (g - kg) ** 2 + (b - kb) ** 2);
    if (d < T) data[i + 3] = 0;
    else if (d < T + SOFT) data[i + 3] = (data[i + 3] * (d - T)) / SOFT;
    if (despillGreen) data[i + 1] = Math.min(g, Math.max(r, b));
    else data[i + 2] = Math.min(b, Math.max(r, g));
  }
}

function resolvedWatermark() {
  const wm = E.P?.watermark != null ? E.P.watermark : state.config.watermark_text;
  return String(wm || "").trim();
}

function drawWatermark(ctx) {
  const text = resolvedWatermark();
  if (!text) return;
  ctx.font = 'bold 46px "Noto Sans", sans-serif';
  ctx.textBaseline = "top";
  const w = ctx.measureText(text).width + 4;
  const h = 62;
  const bounce = (v, span) => Math.abs(((E.t * v) % (2 * span)) - span);
  const x = bounce(WATERMARK_SPEED.vx, W - w);
  const y = bounce(WATERMARK_SPEED.vy, H - h);
  ctx.lineWidth = 4;
  ctx.strokeStyle = "rgba(0,0,0,0.18)";
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  ctx.strokeText(text, x + 2, y + 2);
  ctx.fillText(text, x + 2, y + 2);
}

const corners = (r) => [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]];

function drawCardFrame(ctx, r, crop) {
  const color = crop ? "#fe2c55" : "#25f4ee";
  ctx.strokeStyle = color;
  ctx.lineWidth = 5;
  ctx.setLineDash(crop ? [] : [18, 12]);
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  ctx.setLineDash([]);
  ctx.fillStyle = color;
  if (!crop) {
    for (const [x, y] of corners(r)) ctx.fillRect(x - HANDLE / 2, y - HANDLE / 2, HANDLE, HANDLE);
    return;
  }
  const L = HANDLE * 1.6;
  const T = 10;
  ctx.fillRect(r.x + r.w / 2 - L / 2, r.y - T / 2, L, T);
  ctx.fillRect(r.x + r.w / 2 - L / 2, r.y + r.h - T / 2, L, T);
  ctx.fillRect(r.x - T / 2, r.y + r.h / 2 - L / 2, T, L);
  ctx.fillRect(r.x + r.w - T / 2, r.y + r.h / 2 - L / 2, T, L);
  for (const [x, y] of corners(r)) {
    const sx = x === r.x ? 1 : -1;
    const sy = y === r.y ? 1 : -1;
    ctx.fillRect(x - T / 2, sy > 0 ? y - T / 2 : y - L + T / 2, T, L);
    ctx.fillRect(sx > 0 ? x - T / 2 : x - L + T / 2, y - T / 2, L, T);
  }
}

export function draw() {
  const cv = canvas();
  if (!cv || !E.P || !E.tl) return;
  const ctx = cv.getContext("2d");
  const k = cv.width / W;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);

  if (bgVideo.readyState >= 2 && bgVideo.videoWidth) {
    const vw = bgVideo.videoWidth;
    const vh = bgVideo.videoHeight;
    const sc = Math.max(W / vw, H / vh);
    const sw = W / sc;
    const sh = H / sc;
    ctx.drawImage(bgVideo, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, W, H);
  }

  const cur = E.P.segments.find((s) => E.t >= E.tl.shows[s.id].start && E.t < E.tl.shows[s.id].end);
  E.stageCard = null;
  const img = cur && cardImg(cur);
  if (img) {
    const full = cardRect(cur, img);
    const r = cropRect(cur, full);
    const [l, t] = cur.crop || NO_CROP;
    const nw = img.naturalWidth;
    const nh = img.naturalHeight;
    if (E.cropping === cur.id) {
      ctx.globalAlpha = 0.3;
      ctx.drawImage(img, full.x, full.y, full.w, full.h);
      ctx.globalAlpha = 1;
    }
    if (r.w >= 1 && r.h >= 1) {
      ctx.drawImage(img, l * nw, t * nh, (r.w / full.w) * nw, (r.h / full.h) * nh, r.x, r.y, r.w, r.h);
    }
    E.stageCard = { id: cur.id, ...r, full, nw, nh };
  }

  for (const m of E.P.memes) {
    const span = E.tl.memes[m.id];
    if (E.t < span.start || E.t >= span.end) continue;
    const v = media.get(m.id);
    if (!v || v.readyState < 2) continue;
    const { x, y, w, h } = memeBox(m);
    const ow = Math.max(1, Math.round(w * k));
    const oh = Math.max(1, Math.round(h * k));
    off.width = ow;
    off.height = oh;
    octx.drawImage(v, 0, 0, ow, oh);
    const info = memeInfo(m.path);
    const key = m.chroma === false ? null : info?.key || (m.chroma ? "0x00ff00" : null);
    if (key) {
      const d = octx.getImageData(0, 0, ow, oh);
      keyOut(d.data, key, parseInt(key.slice(4, 6), 16) >= parseInt(key.slice(6, 8), 16));
      octx.putImageData(d, 0, 0);
    }
    ctx.drawImage(off, x, y, w, h);
    if (E.sel?.type === "meme" && E.sel.id === m.id) {
      ctx.strokeStyle = "#25f4ee";
      ctx.lineWidth = 4;
      ctx.setLineDash([16, 10]);
      ctx.strokeRect(x, y, w, h);
      ctx.setLineDash([]);
    }
  }

  for (const x of E.P.texts) {
    const span = E.tl.texts[x.id];
    if (!x.text.trim() || E.t < span.start || E.t >= span.end) continue;
    const ti = textImg(x.text);
    if (!ti) continue;
    const y = { top: TEXT_TOP, middle: (H - ti.naturalHeight) / 2, bottom: H - SAFE_BOTTOM - ti.naturalHeight }[x.position];
    ctx.drawImage(ti, (W - ti.naturalWidth) / 2, y);
  }
  drawWatermark(ctx);
  if (E.stageCard && E.sel?.type === "seg" && E.sel.id === E.stageCard.id) {
    drawCardFrame(ctx, E.stageCard, E.cropping === E.stageCard.id);
  }
  $("#timeLabel").textContent = `${fmtT(E.t)} / ${fmtT(E.tl.total)}`;
}

function syncEl(el, active, pos, rate = 1) {
  if (!active) {
    if (!el.paused) el.pause();
    return;
  }
  if (E.playing) {
    el.playbackRate = rate;
    if (el.paused) {
      el.currentTime = pos;
      el.play().catch(() => {});
    } else if (Math.abs(el.currentTime - pos) > 0.3) {
      el.currentTime = pos;
    }
  } else {
    if (!el.paused) el.pause();
    if (Math.abs(el.currentTime - pos) > 0.04) el.currentTime = pos;
  }
}

export function syncMedia() {
  if (!E.P || !E.tl) return;
  if (E.P.background) {
    const src = fileUrl("backgrounds", E.P.background.path);
    if (bgVideo.dataset.src !== src) {
      bgVideo.src = src;
      bgVideo.dataset.src = src;
    }
    syncEl(bgVideo, true, bgTime(E.t));
  }
  const live = new Set();
  for (const s of E.P.segments) {
    if (!hasAudio(s)) continue;
    live.add(s.id);
    const span = E.tl.seg[s.id];
    const el = mediaEl(s.id, "audio", s.audio.url);
    syncEl(el, E.playing && E.t >= span.start && E.t < span.start + span.voice, (E.t - span.start) * E.P.speed, E.P.speed);
  }
  for (const m of E.P.memes) {
    live.add(m.id);
    const span = E.tl.memes[m.id];
    const el = mediaEl(m.id, "video", fileUrl("memes", m.path));
    el.volume = Math.min(1, m.volume);
    el.muted = !E.playing;
    syncEl(el, E.t >= span.start && E.t < span.end, E.t - span.start);
  }
  for (const x of E.P.sfx) {
    live.add(x.id);
    const span = E.tl.sfx[x.id];
    const el = mediaEl(x.id, "audio", fileUrl("sfx", x.path));
    el.volume = clamp(x.volume, 0, 1);
    syncEl(el, E.playing && E.t >= span.start && E.t < span.end, E.t - span.start);
  }
  for (const mu of E.P.music) {
    live.add(mu.id);
    const span = E.tl.music[mu.id];
    const el = mediaEl(mu.id, "audio", fileUrl("music", mu.path));
    el.volume = clamp(mu.volume, 0, 1);
    const dur = musicInfo(mu.path)?.duration || 1e9;
    syncEl(el, E.playing && E.t >= span.start && E.t < span.end, (E.t - span.start) % dur);
  }
  for (const [id, el] of media) {
    if (!live.has(id)) {
      el.pause();
      media.delete(id);
    }
  }
}

function tick(now) {
  if (!E.playing) return;
  E.t = E.t0 + (now - E.wall0) / 1000;
  if (E.t >= E.tl.total) {
    E.t = E.tl.total;
    pause();
  }
  syncMedia();
  draw();
  E.hooks.updatePlayhead?.(true);
  if (E.playing) requestAnimationFrame(tick);
}

export function play() {
  if (!E.P || !E.tl) return;
  if (E.t >= E.tl.total - 0.05) E.t = 0;
  E.playing = true;
  E.t0 = E.t;
  E.wall0 = performance.now();
  $("#playBtn").textContent = "⏸";
  syncMedia();
  requestAnimationFrame(tick);
}

export function pause() {
  if (!E.playing) return;
  E.playing = false;
  $("#playBtn").textContent = "▶";
  bgVideo.pause();
  for (const el of media.values()) el.pause();
  syncMedia();
}

export function seek(time) {
  if (!E.tl) return;
  E.t = clamp(time, 0, E.tl.total);
  if (E.playing) {
    E.t0 = E.t;
    E.wall0 = performance.now();
    for (const el of media.values()) el.pause();
  }
  syncMedia();
  draw();
  E.hooks.updatePlayhead?.();
}

// ── Tương tác kéo / phóng to / cắt trực tiếp trên Stage ──
let stageDrag = null;
let wheelTimer = null;

export function setCropping(id) {
  E.cropping = id;
  E.hooks.renderInspector?.();
  draw();
}

export function cropToFrame(seg) {
  const r = E.stageCard?.id === seg.id && E.stageCard.full;
  if (!r) return toast("Hãy cho thẻ hiện trên khung hình trước");
  const c = [
    Math.max(0, -r.x) / r.w,
    Math.max(0, -r.y) / r.h,
    Math.max(0, r.x + r.w - W) / r.w,
    Math.max(0, r.y + r.h - H) / r.h,
  ];
  if (c[0] + c[2] > 1 - CROP_MIN || c[1] + c[3] > 1 - CROP_MIN) {
    return toast("Thẻ gần như nằm ngoài khung, không cắt được");
  }
  if (!c.some((v) => v > 0)) return toast("Thẻ không tràn khung");
  changedCrop(seg, c);
}

function changedCrop(seg, c) {
  snapshot();
  seg.crop = c.map((v) => Math.round(v * 1000) / 1000);
  changed({ noTts: true });
}

function cropEdges(p, r) {
  const near = (a, b) => Math.abs(a - b) < HANDLE;
  const inX = p.x > r.x - HANDLE && p.x < r.x + r.w + HANDLE;
  const inY = p.y > r.y - HANDLE && p.y < r.y + r.h + HANDLE;
  const e = { l: inY && near(p.x, r.x), r: inY && near(p.x, r.x + r.w), t: inX && near(p.y, r.y), b: inX && near(p.y, r.y + r.h) };
  if (e.l && e.r) e[Math.abs(p.x - r.x) < Math.abs(p.x - r.x - r.w) ? "r" : "l"] = false;
  if (e.t && e.b) e[Math.abs(p.y - r.y) < Math.abs(p.y - r.y - r.h) ? "b" : "t"] = false;
  return e.l || e.r || e.t || e.b ? e : null;
}

function dragCrop(seg, edges, p, full) {
  const c = [...(seg.crop || NO_CROP)];
  const fx = (p.x - full.x) / full.w;
  const fy = (p.y - full.y) / full.h;
  if (edges.l) c[0] = clamp(fx, 0, 1 - c[2] - CROP_MIN);
  if (edges.r) c[2] = clamp(1 - fx, 0, 1 - c[0] - CROP_MIN);
  if (edges.t) c[1] = clamp(fy, 0, 1 - c[3] - CROP_MIN);
  if (edges.b) c[3] = clamp(1 - fy, 0, 1 - c[1] - CROP_MIN);
  seg.crop = c.map((v) => Math.round(v * 1000) / 1000);
}

function stagePoint(e) {
  const r = canvas().getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
}

function stageHit(p) {
  const r = E.stageCard;
  if (!r) return null;
  if (E.cropping === r.id) {
    const edges = cropEdges(p, r);
    if (edges) return { crop: edges };
  } else if (
    E.sel?.type === "seg" &&
    E.sel.id === r.id &&
    corners(r).some(([x, y]) => Math.abs(p.x - x) < HANDLE && Math.abs(p.y - y) < HANDLE)
  ) {
    return "resize";
  }
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h ? "move" : null;
}

function cropCursor(e) {
  if ((e.l && e.t) || (e.r && e.b)) return "nwse-resize";
  if ((e.r && e.t) || (e.l && e.b)) return "nesw-resize";
  return e.l || e.r ? "ew-resize" : "ns-resize";
}

export function initStageEvents() {
  const cv = canvas();
  cv.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !E.P) return;
    const p = stagePoint(e);
    const mode = stageHit(p);
    if (!mode) return;
    if (E.playing) pause();
    const seg = findItem("seg", E.stageCard.id);
    if (!(E.sel?.type === "seg" && E.sel.id === seg.id)) E.hooks.select?.("seg", seg.id);
    snapshot();
    const cx = E.stageCard.x + E.stageCard.w / 2;
    const cy = E.stageCard.y + E.stageCard.h / 2;
    stageDrag = {
      seg,
      mode,
      p0: p,
      dx: seg.dx || 0,
      dy: seg.dy || 0,
      scale: seg.scale ?? 1,
      cx,
      cy,
      card: E.stageCard,
      dist: Math.max(20, Math.hypot(p.x - cx, p.y - cy)),
    };
    cv.setPointerCapture(e.pointerId);
  });

  cv.addEventListener("pointermove", (e) => {
    const p = stagePoint(e);
    if (!stageDrag) {
      const mode = stageHit(p);
      cv.style.cursor = mode?.crop ? cropCursor(mode.crop) : mode === "resize" ? "nwse-resize" : mode ? "move" : "";
      return;
    }
    const d = stageDrag;
    if (d.mode === "move") {
      let dx = d.dx + p.x - d.p0.x;
      let dy = d.dy + p.y - d.p0.y;
      if (Math.abs(dx) < SNAP) dx = 0;
      if (Math.abs(dy) < SNAP) dy = 0;
      d.seg.dx = Math.round(dx);
      d.seg.dy = Math.round(dy);
    } else if (d.mode.crop) {
      dragCrop(d.seg, d.mode.crop, p, d.card.full);
    } else {
      setScale(d.seg, round2(clamp((d.scale * Math.hypot(p.x - d.cx, p.y - d.cy)) / d.dist, 0.2, 5)), d.card.nw, d.card.nh);
    }
    d.moved = true;
    draw();
    E.hooks.updateCardFields?.(d.seg);
  });

  const endDrag = () => {
    const d = stageDrag;
    stageDrag = null;
    if (!d) return;
    if (d.moved) changed({ noTts: true });
    else E.history.pop();
  };
  cv.addEventListener("pointerup", endDrag);
  cv.addEventListener("pointercancel", endDrag);

  cv.addEventListener("wheel", (e) => {
    if (!E.P || !E.stageCard || stageHit(stagePoint(e)) === null) return;
    e.preventDefault();
    const seg = findItem("seg", E.stageCard.id);
    if (!wheelTimer) {
      snapshot();
      if (!(E.sel?.type === "seg" && E.sel.id === seg.id)) E.hooks.select?.("seg", seg.id);
    }
    setScale(seg, round2(clamp((seg.scale ?? 1) * (e.deltaY < 0 ? 1.06 : 1 / 1.06), 0.2, 5)), E.stageCard.nw, E.stageCard.nh);
    draw();
    E.hooks.updateCardFields?.(seg);
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => {
      wheelTimer = null;
      changed({ noTts: true });
    }, 350);
  }, { passive: false });
}
