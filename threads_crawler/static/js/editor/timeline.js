// Timeline 6 hàng: vẽ thước thời gian, kéo đổi thứ tự / thời điểm / độ dài và kéo-thả meme/sfx.
import { $, $$, esc, fmtDur, store } from "../core.js";
import { bgTime, draw, seek } from "./stage.js";
import {
  anchorAt, clamp, E, findItem, hasAudio, isCropped, LEAD_IN, musicInfo, musicName,
  mutate, POST_COLORS, round1, sfxName, thumbUrl, voiceLabel,
} from "./state.js";

const content = () => $("#tlContent");
const scroller = () => $("#tlScroll");
const row = (name) => $(`.tl-row[data-row="${name}"]`);

function tickStep() {
  for (const s of [1, 2, 5, 10, 15, 30, 60]) if (s * E.pps >= 56) return s;
  return 120;
}

export function updatePlayhead(follow = false) {
  const x = E.t * E.pps;
  $("#tlPlayhead").style.left = x + "px";
  if (follow) {
    const sc = scroller();
    if (x > sc.scrollLeft + sc.clientWidth - 60 || x < sc.scrollLeft) sc.scrollLeft = x - 120;
  }
}

export function fitZoom() {
  if (!E.tl) return;
  E.pps = clamp((scroller().clientWidth - 40) / (E.tl.total + 1), 8, 140);
  $("#zoom").value = E.pps;
  store.set("tlZoom", E.pps);
  renderTimeline();
}

export function select(type, id) {
  E.sel = type ? { type, id } : null;
  if (E.cropping && !(type === "seg" && id === E.cropping)) E.cropping = null;
  const show = type === "seg" && E.tl?.shows[id];
  if (show && !E.playing && (E.t < show.start || E.t >= show.end)) seek(show.start + 0.05);
  $$("#tlContent .tl-item").forEach((el) => el.classList.toggle("sel", el.dataset.type === type && el.dataset.id === id));
  E.hooks.renderInspector?.();
  draw();
}

export function renderTimeline() {
  if (!E.P || !E.tl || !$("#tab-create").classList.contains("active")) return;
  if (E.drag && E.drag.type !== "playhead") {
    E.renderPending = true;
    return;
  }
  E.renderPending = false;
  const width = Math.max(scroller().clientWidth, (E.tl.total + 6) * E.pps);
  content().style.width = width + "px";

  const step = tickStep();
  const minor = step >= 5 ? step / 5 : step / 2;
  let ruler = "";
  for (let s = 0; s * E.pps < width; s += minor) {
    const major = Math.abs(s / step - Math.round(s / step)) < 1e-6;
    ruler += major
      ? `<div class="tl-tick" style="left:${s * E.pps}px">${fmtDur(s)}</div>`
      : `<div class="tl-tick minor" style="left:${s * E.pps}px"></div>`;
  }
  ruler += `<div class="tl-end" style="left:${E.tl.total * E.pps}px;right:0"></div>`;
  $("#tlRuler").innerHTML = ruler;

  const box = (start, end) => `left:${start * E.pps}px;width:${Math.max(6, (end - start) * E.pps)}px`;
  const isSel = (type, id) => (E.sel?.type === type && E.sel.id === id ? "sel" : "");
  const endMark = `<div class="tl-end" style="left:${E.tl.total * E.pps}px;right:0"></div>`;

  row("text").innerHTML = E.P.texts.map((x) => {
    const s = E.tl.texts[x.id];
    return `<div class="tl-item text ${isSel("text", x.id)}" data-type="text" data-id="${x.id}" style="${box(s.start, s.end)}" title="${esc(x.text)}">
      <span class="lbl">✏️ ${esc(x.text || "(trống)")}</span><span class="sub">${x.duration ? x.duration.toFixed(1) + "s" : "đến hết"}</span>
      <div class="handle" title="Kéo để đổi độ dài"></div></div>`;
  }).join("") + endMark;

  row("seg").innerHTML = E.P.segments.map((s, i) => {
    const span = E.tl.seg[s.id];
    const color = POST_COLORS[Math.max(0, E.P.post_codes.indexOf(s.post_code)) % POST_COLORS.length];
    const icon = !s.read_text.trim() ? "🔇" : E.ttsCurrent === s.id ? "⏳" : hasAudio(s) ? "🔊" : "≈";
    const holdW = (s.hold || 0) * E.pps;
    return `<div class="tl-item seg ${isSel("seg", s.id)} ${span.est ? "est" : ""}" data-type="seg" data-id="${s.id}"
        style="${box(span.start, span.end)};background:${color}" title="${esc(s.username)}: ${esc(s.display_text.slice(0, 200))}">
      ${holdW ? `<div class="hold" style="width:${holdW}px" title="Giữ thêm ${s.hold}s"></div>` : ""}
      <span class="lbl">${i + 1}. ${icon} @${esc(s.username)}${s.page_label ? ` (${s.page_label})` : ""}${(s.scale ?? 1) !== 1 ? ` 🔍${Math.round(s.scale * 100)}%` : ""}${isCropped(s) ? " ✂" : ""}${s.voice ? ` 🗣 ${esc(voiceLabel(s.voice))}` : ""}</span>
      <span class="sub">${esc(s.display_text.replace(/\s+/g, " ").slice(0, 80))}</span>
      <div class="handle" title="Kéo để giữ thẻ lâu hơn"></div></div>`;
  }).join("") + endMark + '<div class="tl-insert hidden" id="tlInsert"></div>';

  row("meme").innerHTML = E.P.memes.map((m) => {
    const s = E.tl.memes[m.id];
    return `<div class="tl-item meme ${isSel("meme", m.id)}" data-type="meme" data-id="${m.id}" style="${box(s.start, s.end)}" title="${esc(m.path)}">
      <img src="${thumbUrl("memes", m.path)}" alt=""><span class="lbl">${esc(m.path.split(/[\\/]/).pop().replace(/\.\w+$/, ""))}</span>
      <div class="handle" title="Kéo để cắt ngắn"></div></div>`;
  }).join("") + endMark;

  row("sfx").innerHTML = E.P.sfx.map((x) => {
    const s = E.tl.sfx[x.id];
    return `<div class="tl-item sfx ${isSel("sfx", x.id)}" data-type="sfx" data-id="${x.id}" style="${box(s.start, s.end)}" title="${esc(sfxName(x.path))}">
      <span class="lbl">🔊 ${esc(sfxName(x.path))}</span><span class="sub">${Math.round(x.volume * 100)}%</span>
      <div class="handle" title="Kéo để cắt ngắn"></div></div>`;
  }).join("") + endMark;

  row("music").innerHTML = E.P.music.map((mu) => {
    const s = E.tl.music[mu.id];
    return `<div class="tl-item music ${isSel("music", mu.id)}" data-type="music" data-id="${mu.id}" style="${box(s.start, s.end)}">
      <span class="lbl">🎵 ${esc(musicInfo(mu.path) ? musicName(musicInfo(mu.path)) : mu.path.split(/[\\/]/).pop())}</span><span class="sub">${Math.round(mu.volume * 100)}% · ${mu.end == null ? "đến hết" : (s.end - s.start).toFixed(1) + "s"}</span>
      <div class="handle" title="Kéo để đổi độ dài"></div></div>`;
  }).join("") + endMark;

  row("bg").innerHTML = E.P.background
    ? `<div class="tl-item bg ${isSel("bg", "bg")}" data-type="bg" data-id="bg" style="${box(0, E.tl.total)}">
        <span class="lbl">🎞 ${esc(E.P.background.path.replace(/\.\w+$/, "").slice(0, 60))}</span>
        <span class="sub">lấy từ ${fmtDur(bgTime(0))} — bấm để đổi</span></div>` + endMark
    : endMark;
  updatePlayhead();
}

const timeAtClientX = (x) => (x - content().getBoundingClientRect().left) / E.pps;

function insertIndex(center, id) {
  const others = E.P.segments.filter((s) => s.id !== id);
  return { others, idx: others.filter((s) => (E.tl.seg[s.id].start + E.tl.seg[s.id].end) / 2 < center).length };
}

function showInsert(center) {
  const { others, idx } = insertIndex(center, E.drag.id);
  const x = idx === 0
    ? (others.length ? E.tl.seg[others[0].id].start : LEAD_IN)
    : E.tl.seg[others[idx - 1].id].end + E.P.gap / 2;
  const el = $("#tlInsert");
  el.style.left = x * E.pps - 1 + "px";
  el.classList.remove("hidden");
}

function applyDrag(d, dt, pointerTime) {
  const it = findItem(d.type, d.id);
  if (!it) return renderTimeline();
  mutate(() => {
    if (d.type === "seg") {
      if (d.mode === "move") {
        const { others, idx } = insertIndex(pointerTime, d.id);
        others.splice(idx, 0, it);
        E.P.segments = others;
      } else {
        it.hold = round1(Math.max(0, (it.hold || 0) + dt));
      }
    } else if (d.type === "meme") {
      const s = E.tl.memes[it.id];
      if (d.mode === "move") {
        it.anchor = anchorAt(Math.max(0, s.start + dt));
        delete it.holdSeg;
      } else {
        it.duration = round1(clamp(s.end - s.start + dt, 0.3, s.full));
        E.hooks.adjustHold?.(it, s.end - s.start, it.duration);
      }
    } else if (d.type === "sfx") {
      const s = E.tl.sfx[it.id];
      if (d.mode === "move") it.anchor = anchorAt(Math.max(0, s.start + dt));
      else it.duration = round1(clamp(s.end - s.start + dt, 0.1, s.full));
    } else if (d.type === "text") {
      const s = E.tl.texts[it.id];
      if (d.mode === "move") it.anchor = anchorAt(Math.max(0, s.start + dt));
      else it.duration = round1(Math.max(0.5, s.end - s.start + dt));
    } else if (d.type === "music") {
      const s = E.tl.music[it.id];
      if (d.mode === "move") {
        it.start = round1(Math.max(0, it.start + dt));
        if (it.end != null) it.end = round1(it.start + (s.end - s.start));
      } else {
        it.end = round1(Math.max(it.start + 0.5, s.end + dt));
      }
    }
  });
}

export function initTimelineEvents() {
  const c = content();
  c.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !E.P) return;
    const item = e.target.closest(".tl-item");
    if (!item) {
      seek(timeAtClientX(e.clientX));
      E.drag = { type: "playhead" };
      c.setPointerCapture(e.pointerId);
      return;
    }
    const { type, id } = item.dataset;
    select(type, id);
    if (type === "bg") return;
    E.drag = {
      type,
      id,
      el: item,
      mode: e.target.closest(".handle") ? "resize" : "move",
      x0: e.clientX,
      left: item.offsetLeft,
      width: item.offsetWidth,
      moved: false,
    };
    item.setPointerCapture(e.pointerId);
  });

  c.addEventListener("pointermove", (e) => {
    if (!E.drag) return;
    if (E.drag.type === "playhead") return seek(timeAtClientX(e.clientX));
    const dx = e.clientX - E.drag.x0;
    if (!E.drag.moved && Math.abs(dx) < 4) return;
    E.drag.moved = true;
    E.drag.el.classList.add("dragging");
    if (E.drag.mode === "move") {
      const left = Math.max(0, E.drag.left + dx);
      E.drag.el.style.left = left + "px";
      if (E.drag.type === "seg") showInsert(timeAtClientX(e.clientX));
    } else {
      E.drag.el.style.width = Math.max(8, E.drag.width + dx) + "px";
    }
  });

  const endPointer = (e) => {
    const d = E.drag;
    E.drag = null;
    $("#tlInsert")?.classList.add("hidden");
    if (!d || d.type === "playhead" || !d.moved) {
      if (E.renderPending) renderTimeline();
      return;
    }
    applyDrag(d, (e.clientX - d.x0) / E.pps, timeAtClientX(e.clientX));
  };
  c.addEventListener("pointerup", endPointer);
  c.addEventListener("pointercancel", endPointer);

  const dropRow = (e) =>
    (e.dataTransfer.types.includes("text/meme") ? "meme" : e.dataTransfer.types.includes("text/sfx") ? "sfx" : null);
  c.addEventListener("dragover", (e) => {
    const r = dropRow(e);
    if (!r) return;
    e.preventDefault();
    row(r).classList.add("drop");
  });
  const clearDrop = () => ["meme", "sfx"].forEach((r) => row(r).classList.remove("drop"));
  c.addEventListener("dragleave", clearDrop);
  c.addEventListener("drop", (e) => {
    clearDrop();
    const time = Math.max(0, timeAtClientX(e.clientX));
    const meme = e.dataTransfer.getData("text/meme");
    const sfx = e.dataTransfer.getData("text/sfx");
    if (!meme && !sfx) return;
    e.preventDefault();
    if (!E.P) return;
    meme ? E.hooks.addMeme?.(meme, time) : E.hooks.insertSfx?.(sfx, time);
  });
}
