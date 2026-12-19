// Thư viện Meme / SFX / Nhạc nền, upload video của tôi và thao tác thêm/nhân bản/xóa mục trên timeline.
import { $, $$, api, esc, fmtDur, state, store, toast } from "../core.js";
import { removeSegments } from "./posts.js";
import { pause } from "./stage.js";
import {
  anchorAt, defaults, E, fileUrl, findItem, fmtT, memeInfo, memeName,
  musicInfo, musicName, mutate, round1, saveDefaults, sfxName, thumbUrl, uid,
} from "./state.js";

const sfxAudio = new Audio();
let sfxPlaying = null;
let previewPath = null;

sfxAudio.addEventListener("ended", () => {
  sfxPlaying = null;
  renderSfxLib();
  renderMusicLib();
});

export const libTab = () => store.get("libTab", "memes");

export function memeLen(m) {
  const full = memeInfo(m.path)?.duration || 3;
  return Math.min(m.duration || full, full);
}

export function adjustHold(m, oldLen, newLen) {
  const seg = m.holdSeg && findItem("seg", m.holdSeg);
  if (seg) seg.hold = round1(Math.max(0, (seg.hold || 0) + newLen - oldLen));
}

export function deleteSelected() {
  if (!E.sel || E.sel.type === "bg") return;
  const { type, id } = E.sel;
  mutate(() => {
    if (type === "seg") {
      const seg = findItem("seg", id);
      removeSegments((s) => s.id === id);
      const ps = seg && E.P.posts[seg.post_code];
      if (ps && seg.kind === "reply" && !E.P.segments.some((s) => s.code === seg.code)) {
        ps.replies = ps.replies.filter((c) => c !== seg.code);
      }
    }
    if (type === "meme") {
      const m = findItem("meme", id);
      if (m) adjustHold(m, memeLen(m), 0);
      E.P.memes = E.P.memes.filter((x) => x.id !== id);
    }
    if (type === "sfx") E.P.sfx = E.P.sfx.filter((x) => x.id !== id);
    if (type === "text") E.P.texts = E.P.texts.filter((m) => m.id !== id);
    if (type === "music") E.P.music = E.P.music.filter((m) => m.id !== id);
    E.sel = null;
  }, { posts: type === "seg" });
}

export function duplicateSeg(id) {
  const seg = findItem("seg", id);
  if (!seg) return;
  mutate(() => {
    const copy = { ...structuredClone(seg), id: uid(), hold: 0 };
    E.P.segments.splice(E.P.segments.indexOf(seg) + 1, 0, copy);
    E.sel = { type: "seg", id: copy.id };
  });
  toast(`Đã nhân bản thành thẻ ${E.P.segments.findIndex((s) => s.id === E.sel.id) + 1}`);
}

export function addMeme(path, time) {
  mutate(() => {
    const m = { id: uid(), path, anchor: anchorAt(time), duration: null, position: "bottom-right", size: 0.4, volume: 0.6, chroma: null };
    E.P.memes.push(m);
    E.sel = { type: "meme", id: m.id };
  });
}

function insertMeme(path) {
  const seg = E.sel?.type === "seg" && findItem("seg", E.sel.id);
  if (!seg) return addMeme(path, E.t);
  const len = Math.min(memeInfo(path)?.duration || 3, 60);
  mutate(() => {
    const span = E.tl.seg[seg.id];
    E.P.memes.push({
      id: uid(),
      path,
      anchor: { seg: seg.id, offset: span.end - span.start },
      duration: null,
      position: "bottom-right",
      size: 0.4,
      volume: 0.6,
      chroma: null,
      holdSeg: seg.id,
    });
    seg.hold = round1((seg.hold || 0) + len);
  });
  toast(`Đã chèn meme sau thẻ ${E.P.segments.indexOf(seg) + 1} (+${len.toFixed(1)}s)`);
}

export function insertSfx(path, time = null) {
  const seg = time == null && E.sel?.type === "seg" && findItem("seg", E.sel.id);
  const meme = time == null && E.sel?.type === "meme" && findItem("meme", E.sel.id);
  const x = { id: uid(), path, anchor: null, duration: null, volume: 0.6 };
  x.anchor = seg ? { seg: seg.id, offset: 0 } : meme ? { ...meme.anchor } : anchorAt(time ?? E.t);
  mutate(() => {
    E.P.sfx.push(x);
    if (!seg) E.sel = { type: "sfx", id: x.id };
  });
  toast(seg
    ? `🔊 Đã chèn "${sfxName(path)}" vào đầu thẻ ${E.P.segments.indexOf(seg) + 1}`
    : `🔊 Đã chèn "${sfxName(path)}" tại ${fmtT(E.tl.sfx[x.id].start)}`);
}

export function addText() {
  mutate(() => {
    const x = { id: uid(), text: "", anchor: anchorAt(E.t), duration: 3, position: "top" };
    E.P.texts.push(x);
    E.sel = { type: "text", id: x.id };
  });
  $("#inspector textarea[data-f=text]")?.focus();
}

export function addMusic(path) {
  const list = state.materials.music;
  if (!list.length) return toast("Chưa có nhạc trong materials/background_musics", true);
  if (typeof path !== "string") return showLibTab("music");
  mutate(() => {
    const mu = { id: uid(), path, start: round1(E.t), end: null, volume: defaults().musicVolume };
    E.P.music.push(mu);
    E.sel = { type: "music", id: mu.id };
  });
}

export function updateMemeHint() {
  const seg = E.P && E.sel?.type === "seg" && findItem("seg", E.sel.id);
  const n = seg && E.P.segments.indexOf(seg) + 1;
  $("#memeHint").textContent = libTab() === "music"
    ? E.sel?.type === "music" ? "Bấm ▶ để nghe thử · \"Dùng\" để thay nhạc của đoạn đang chọn"
      : "Bấm ▶ để nghe thử · \"Dùng\" để đặt làm nhạc nền của video · ➕ thêm một đoạn nhạc tại đầu phát"
    : libTab() === "sfx"
      ? seg ? `Bấm ➕ để chèn sfx vào đầu thẻ ${n}`
        : E.sel?.type === "meme" ? "Bấm ➕ để chèn sfx cùng lúc với meme đang chọn"
          : "Bấm sfx để nghe thử · ➕ chèn tại đầu phát · chọn thẻ trên timeline để chèn vào đầu thẻ đó · hoặc kéo vào hàng SFX"
      : seg ? `Bấm meme để chèn sau thẻ ${n} — thẻ sẽ chờ thêm bằng độ dài meme`
        : "Bấm meme để xem trước · chọn một thẻ trên timeline để chèn meme ngay sau thẻ đó";
}

export function renderMemeLib() {
  const all = state.materials.memes;
  const cats = [...new Set(all.map((m) => m.category))].sort((a, b) => a.localeCompare(b, "vi"));
  const label = (c) => (c || "chung").replaceAll("_", " ");
  const cur = store.get("memeCat", "");
  $("#memeCat").innerHTML = `<option value="">😹 Tất cả meme (${all.length})</option>`
    + cats.map((c) => `<option value="${esc(c)}" ${c === cur ? "selected" : ""}>${esc(label(c))} (${all.filter((m) => m.category === c).length})</option>`).join("");
  const q = $("#memeSearch").value.trim().toLowerCase();
  const memes = all.filter((m) => (!cur || m.category === cur) && (!q || memeName(m).toLowerCase().includes(q)));
  $("#memeLib").innerHTML = memes.length ? memes.map((m) => `
    <div class="meme-item" draggable="true" data-meme="${esc(m.path)}" title="Bấm để xem trước · kéo vào hàng Meme">
      <div class="thumb checker"><img src="${thumbUrl("memes", m.path)}" loading="lazy" alt=""></div>
      <div class="meta"><b>${esc(memeName(m))}</b><span>${esc(label(m.category))} · ${m.duration.toFixed(1)}s</span></div></div>`).join("")
    : '<span class="muted small">Không có meme nào</span>';
}

export function renderSfxLib() {
  const all = state.materials.sfx || [];
  const cats = [...new Set(all.map((m) => m.category))].sort((a, b) => a.localeCompare(b, "vi"));
  const label = (c) => (c || "chung").replaceAll("_", " ");
  const cur = store.get("sfxCat", "");
  $("#sfxCat").innerHTML = `<option value="">🔊 Tất cả sfx (${all.length})</option>`
    + cats.map((c) => `<option value="${esc(c)}" ${c === cur ? "selected" : ""}>${esc(label(c))} (${all.filter((m) => m.category === c).length})</option>`).join("");
  const q = $("#sfxSearch").value.trim().toLowerCase();
  const list = all.filter((m) => (!cur || m.category === cur) && (!q || sfxName(m.path).toLowerCase().includes(q)));
  $("#sfxLib").innerHTML = list.length ? list.map((m) => `
    <div class="sfx-item ${sfxPlaying === "sfx:" + m.path ? "playing" : ""}" draggable="true" data-sfx="${esc(m.path)}" title="Bấm để nghe thử · kéo vào hàng SFX">
      <span class="play">${sfxPlaying === "sfx:" + m.path ? "⏸" : "▶"}</span>
      <div class="meta"><b>${esc(sfxName(m.path))}</b><span>${esc(label(m.category))} · ${m.duration.toFixed(1)}s</span></div>
      <button class="ghost sm add" data-sact="add" title="Chèn vào video">➕</button></div>`).join("")
    : '<span class="muted small">Chưa có sfx. Chạy <code>uv run threads-crawler sfx</code> để tải về materials/sfx/</span>';
}

export function renderMusicLib() {
  if (libTab() !== "music") return;
  const all = state.materials.music;
  const cats = [...new Set(all.map((m) => m.category))].sort((a, b) => a.localeCompare(b, "vi"));
  const label = (c) => (c || "chung").replaceAll("_", " ");
  const cur = store.get("musicLibCat", "");
  $("#musicCat").innerHTML = `<option value="">🎵 Tất cả nhạc (${all.length})</option>`
    + cats.map((c) => `<option value="${esc(c)}" ${c === cur ? "selected" : ""}>${esc(label(c))} (${all.filter((m) => m.category === c).length})</option>`).join("");
  const q = $("#musicSearch").value.trim().toLowerCase();
  const list = all.filter((m) => (!cur || m.category === cur) && (!q || m.name.toLowerCase().includes(q)));
  const used = new Set(E.P?.music.map((m) => m.path));
  const target = E.P && E.sel?.type === "music" ? "Thay nhạc của đoạn đang chọn" : "Đặt làm nhạc nền của video";
  $("#musicLib").innerHTML = list.length ? list.map((m) => `
    <div class="sfx-item ${sfxPlaying === "music:" + m.path ? "playing" : ""} ${used.has(m.path) ? "used" : ""}" data-music="${esc(m.path)}" title="${esc(m.name)}">
      <span class="play">${sfxPlaying === "music:" + m.path ? "⏸" : "▶"}</span>
      <div class="meta"><b>${esc(musicName(m))}</b><span>${esc(label(m.category))} · ${fmtDur(m.duration)}${used.has(m.path) ? ' · <span class="used-tag">✓ đang dùng</span>' : ""}</span></div>
      <button class="sm primary" data-mact="use" title="${target}">Dùng</button>
      <button class="ghost sm add" data-mact="add" title="Thêm một đoạn nhạc này tại đầu phát">➕</button></div>`).join("")
    : '<span class="muted small">Không có nhạc nào. Thêm file .mp3 vào materials/background_musics/&lt;nhóm&gt;/</span>';
}

function useMusic(path) {
  if (!E.P) return toast("Chưa có video đang làm", true);
  mutate(() => {
    let mu = (E.sel?.type === "music" && findItem("music", E.sel.id)) || E.P.music[0];
    if (!mu) {
      mu = { id: uid(), path, start: 0, end: null, volume: defaults().musicVolume };
      E.P.music.push(mu);
    }
    mu.path = path;
    E.sel = { type: "music", id: mu.id };
  });
  saveDefaults();
  toast(`🎵 ${musicName(musicInfo(path))}`);
}

export function previewAudio(kind, path) {
  if (E.playing) pause();
  if (sfxPlaying === `${kind}:${path}`) return stopSfxPreview();
  sfxAudio.src = fileUrl(kind, path);
  sfxAudio.currentTime = 0;
  sfxAudio.play().catch(() => {});
  sfxPlaying = `${kind}:${path}`;
  renderSfxLib();
  renderMusicLib();
}

export function stopSfxPreview() {
  sfxAudio.pause();
  if (sfxPlaying) {
    sfxPlaying = null;
    renderSfxLib();
    renderMusicLib();
  }
}

export function showLibTab(tab) {
  store.set("libTab", tab);
  $$("#libTabs button").forEach((b) => b.classList.toggle("active", b.dataset.lib === tab));
  $$(".lib-ctl").forEach((el) => el.classList.toggle("hidden", el.dataset.pane !== tab));
  $("#memeLib").classList.toggle("hidden", tab !== "memes");
  $("#sfxLib").classList.toggle("hidden", tab !== "sfx");
  $("#musicLib").classList.toggle("hidden", tab !== "music");
  stopSfxPreview();
  if (tab === "music") renderMusicLib();
  updateMemeHint();
}

function openMemePreview(path) {
  const m = memeInfo(path);
  if (!m) return;
  if (E.playing) pause();
  previewPath = path;
  const seg = E.P && E.sel?.type === "seg" && findItem("seg", E.sel.id);
  $("#memeModalTitle").textContent = memeName(m);
  $("#memeModalInfo").textContent = `${m.category.replaceAll("_", " ") || "chung"} · ${m.duration.toFixed(1)}s`;
  $("#memeInsert").textContent = !E.P ? "Chưa có video đang làm" : seg
    ? `➕ Chèn sau thẻ ${E.P.segments.indexOf(seg) + 1} (+${m.duration.toFixed(1)}s)`
    : `➕ Thêm tại ${fmtT(E.t)}`;
  $("#memeInsert").disabled = !E.P;
  const v = $("#memePreview");
  v.src = fileUrl("memes", path);
  v.play().catch(() => {});
  $("#memeModal").classList.remove("hidden");
}

export function closeMemePreview() {
  const v = $("#memePreview");
  v.pause();
  v.removeAttribute("src");
  v.load();
  $("#memeModal").classList.add("hidden");
  previewPath = null;
}

export function initLibraryEvents() {
  renderMemeLib();
  renderSfxLib();
  showLibTab(libTab());

  $("#memeCat").onchange = () => {
    store.set("memeCat", $("#memeCat").value);
    renderMemeLib();
  };
  $("#memeLib").addEventListener("dragstart", (e) => {
    const m = e.target.closest("[data-meme]");
    if (m) e.dataTransfer.setData("text/meme", m.dataset.meme);
  });
  $("#memeLib").addEventListener("click", (e) => {
    const m = e.target.closest("[data-meme]");
    if (m) openMemePreview(m.dataset.meme);
  });
  $("#memeSearch").oninput = renderMemeLib;

  const clipInput = $("#clipUpload");
  clipInput.onchange = async () => {
    const file = clipInput.files[0];
    if (!file) return;
    toast("Đang thêm video...");
    try {
      const res = await fetch(`/api/materials/upload?name=${encodeURIComponent(file.name)}`, { method: "POST", body: file });
      const d = await res.json();
      if (!res.ok) throw new Error(d.detail || "Không thêm được video");
      state.materials = await api("/api/materials");
      renderMemeLib();
      toast('Đã thêm vào nhóm "video của tôi". Kéo vào hàng Meme trên timeline.');
    } catch (e) {
      toast(e.message, true);
    }
    clipInput.value = "";
  };

  $("#libTabs").onclick = (e) => {
    const b = e.target.closest("[data-lib]");
    if (b) showLibTab(b.dataset.lib);
  };
  $("#sfxCat").onchange = () => {
    store.set("sfxCat", $("#sfxCat").value);
    renderSfxLib();
  };
  $("#sfxSearch").oninput = renderSfxLib;
  $("#musicCat").onchange = () => {
    store.set("musicLibCat", $("#musicCat").value);
    renderMusicLib();
  };
  $("#musicSearch").oninput = renderMusicLib;

  $("#musicLib").addEventListener("click", (e) => {
    const m = e.target.closest("[data-music]");
    if (!m) return;
    const act = e.target.closest("[data-mact]")?.dataset.mact;
    if (act === "use") return useMusic(m.dataset.music);
    if (act === "add") return addMusic(m.dataset.music);
    previewAudio("music", m.dataset.music);
  });
  $("#sfxLib").addEventListener("dragstart", (e) => {
    const m = e.target.closest("[data-sfx]");
    if (m) e.dataTransfer.setData("text/sfx", m.dataset.sfx);
  });
  $("#sfxLib").addEventListener("click", (e) => {
    const m = e.target.closest("[data-sfx]");
    if (!m) return;
    if (!e.target.closest("[data-sact=add]")) return previewAudio("sfx", m.dataset.sfx);
    if (!E.P) return toast("Chưa có video đang làm", true);
    insertSfx(m.dataset.sfx);
  });

  $("#memeInsert").onclick = () => {
    const path = previewPath;
    closeMemePreview();
    if (path && E.P) insertMeme(path);
  };
  $("#memeModalClose").onclick = $("#memeModalCancel").onclick = closeMemePreview;
  $("#memeModal").onclick = (e) => {
    if (e.target.id === "memeModal") closeMemePreview();
  };
}
