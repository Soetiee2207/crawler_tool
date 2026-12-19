// Bảng thuộc tính (phải): cài đặt chung của video hoặc mục đang chọn trên timeline.
import { $, esc, fmtDur, state } from "../core.js";
import { pickBackground } from "./posts.js";
import { cropToFrame, play, seek, setCropping } from "./stage.js";
import {
  anchorAt, changed, clamp, E, findItem, fmtT, hasAudio, isCropped,
  musicName, mutate, NO_CROP, POSITIONS, round1, saveDefaults, segSilentDefault,
  sfxName, SILENT, snapshot, thumbUrl, voiceLabel,
} from "./state.js";
import { playSample } from "./tts.js";

function positionGrid(current, attr = "data-pos") {
  return `<div class="pos-grid">${POSITIONS.map((p) => `<button ${attr}="${p}" class="${p === current ? "on" : ""}" title="${p}"></button>`).join("")}</div>`;
}

function whenPreset(key) {
  if (key === "clear") return null;
  const d = new Date();
  if (key.startsWith("tomorrow")) d.setDate(d.getDate() + 1);
  d.setHours(+key.replace(/\D/g, ""), 0, 0, 0);
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function updateCardFields(seg) {
  const insp = $("#inspector");
  const sc = $("[data-f=scale]", insp);
  if (!sc) return;
  sc.value = seg.scale;
  sc.closest("label").querySelector("b").textContent = `${Math.round(seg.scale * 100)}%`;
  $("[data-f=dx]", insp).value = seg.dx || 0;
  $("[data-f=dy]", insp).value = seg.dy || 0;
}

export function renderInspector() {
  E.hooks.updateMemeHint?.();
  E.hooks.renderMusicLib?.();
  const el = $("#inspector");
  if (!E.P) return (el.innerHTML = "");
  const it = E.sel && findItem(E.sel.type, E.sel.id);
  if (!it) E.sel = null;
  const head = (title, del = true) => `<div class="insp-title"><h2>${title}</h2>
    ${E.sel ? `<div class="row gap">${del ? '<button class="ghost danger sm" data-cmd="delete">🗑 Xóa</button>' : ""}<button class="ghost sm" data-cmd="deselect">✕</button></div>` : ""}</div>`;
  let html = "";

  if (!E.sel) {
    const wmPlaceholder = state.config.watermark_text ? `Mặc định: ${state.config.watermark_text}` : "Đang tắt (nhập để bật riêng video này)";
    html = head("Cài đặt video", false) + `
      <p class="hint">Bấm vào một mục trên timeline để chỉnh nó.</p>
      <label class="field"><span>📅 Ngày giờ đăng TikTok</span>
        <input type="datetime-local" data-f="publish_at" value="${esc(E.P.publish_at || "")}"></label>
      <div class="row gap wrap">${[["today19", "Tối nay 19:00"], ["tomorrow12", "Mai 12:00"], ["tomorrow19", "Mai 19:00"], ["clear", "Chưa hẹn"]]
        .map(([k, l]) => `<button class="ghost sm" data-when="${k}">${l}</button>`).join("")}</div>
      <p class="hint">Video sẽ được lưu vào <code>data/videos/${esc(E.P.publish_at ? E.P.publish_at.slice(0, 10) : "chưa_hẹn_giờ")}/</code>${E.P.publish_at ? `, tên file bắt đầu bằng <code>${esc(E.P.publish_at.slice(11, 13))}h${esc(E.P.publish_at.slice(14, 16))}</code>` : ""}.</p>
      <label class="field"><span>Giọng đọc</span>
        <select data-f="voice">${state.voices.map((v) => `<option value="${esc(v.id)}" ${v.id === E.P.voice ? "selected" : ""}>${esc(v.label)}</option>`).join("")}</select></label>
      <button class="ghost sm" data-cmd="sample">▶ Nghe thử giọng này</button>
      <div class="two">
        <label class="field"><span>Tốc độ đọc <b>${E.P.speed.toFixed(2)}x</b></span><input type="range" data-f="speed" min="0.8" max="1.6" step="0.05" value="${E.P.speed}"></label>
        <label class="field"><span>Chất lượng</span><select data-f="precision">
          <option value="fp32" ${E.P.precision === "fp32" ? "selected" : ""}>Chuẩn</option>
          <option value="int8" ${E.P.precision === "int8" ? "selected" : ""}>Nhanh (int8)</option></select></label>
      </div>
      <label class="field"><span>Nghỉ giữa các thẻ <b>${E.P.gap.toFixed(2)}s</b></span><input type="range" data-f="gap" min="0" max="2" step="0.05" value="${E.P.gap}"></label>
      <label class="field"><span>Thẻ không có lời đọc hiện <b>${segSilentDefault().toFixed(1)}s</b></span><input type="range" data-f="silent" min="0.5" max="10" step="0.1" value="${segSilentDefault()}"></label>
      <label class="field"><span>Kiểu thẻ</span></label>
      <div class="seg-toggle">${["dark", "light"].map((v) => `<button data-theme="${v}" class="${E.P.theme === v ? "active" : ""}">${v === "light" ? "Sáng" : "Tối (như Threads)"}</button>`).join("")}</div>
      <label class="field"><span>Watermark video này <em>(để trống = theo ⚙️ Cài đặt)</em></span>
        <input data-f="watermark" maxlength="60" placeholder="${esc(wmPlaceholder)}" value="${esc(E.P.watermark ?? "")}"></label>
      <h3>Phím tắt</h3>
      <p class="hint">Space: phát/dừng · Delete: xóa mục đang chọn · Ctrl+D: nhân bản thẻ · Ctrl+Z: hoàn tác · ←/→: tua 1 giây</p>`;
  } else if (E.sel.type === "seg") {
    const i = E.P.segments.indexOf(it);
    const span = E.tl.seg[it.id];
    html = head(`Thẻ ${i + 1} · @${esc(it.username)}`) + `
      <p class="hint">${it.kind === "post" ? "Bài viết" : it.reply_to ? "Bình luận → @" + esc(it.reply_to) : "Tác giả viết tiếp"} · ${fmtT(span.start)} → ${fmtT(span.end)}
        ${hasAudio(it) ? "· 🔊 " + it.audio.duration.toFixed(1) + "s" : it.read_text.trim() ? "· ≈ đang chờ giọng đọc" : "· 🔇 không đọc"}</p>
      <label class="field"><span>Chữ trên thẻ</span><textarea rows="6" data-f="display_text">${esc(it.display_text)}</textarea></label>
      <label class="field"><span>Lời đọc <em>(để trống = thẻ im lặng)</em></span><textarea rows="4" data-f="read_text">${esc(it.read_text)}</textarea></label>
      <label class="field"><span>Giọng đọc thẻ này</span>
        <select data-f="segVoice"><option value="">Giọng chung của video (${esc(voiceLabel(E.P.voice))})</option>
          ${state.voices.map((v) => `<option value="${esc(v.id)}" ${v.id === it.voice ? "selected" : ""}>${esc(v.label)}</option>`).join("")}</select></label>
      <label class="field"><span>Thẻ im lặng hiện bao lâu (giây) <em>(khi lời đọc trống; bỏ trống = theo cài đặt chung ${segSilentDefault().toFixed(1)}s)</em></span><input type="number" data-f="silent" min="0.1" max="60" step="0.1" placeholder="${segSilentDefault().toFixed(1)}" value="${it.silent ?? ""}"></label>
      <label class="field"><span>Giữ thẻ thêm (giây) sau khi đọc xong</span><input type="number" data-f="hold" min="0" step="0.5" value="${it.hold || 0}"></label>
      <label class="field"><span>🔍 Cỡ thẻ <b>${Math.round((it.scale ?? 1) * 100)}%</b></span>
        <input type="range" data-f="scale" min="0.2" max="4" step="0.05" value="${it.scale ?? 1}"></label>
      <div class="row gap wrap">${[0.7, 1, 1.5, 2, 3].map((z) => `<button class="ghost sm ${Math.abs((it.scale ?? 1) - z) < 1e-3 ? "on" : ""}" data-scale="${z}">${Math.round(z * 100)}%</button>`).join("")}</div>
      <div class="two">
        <label class="field"><span>Dời ngang (px)</span><input type="number" data-f="dx" step="10" value="${it.dx || 0}"></label>
        <label class="field"><span>Dời dọc (px)</span><input type="number" data-f="dy" step="10" value="${it.dy || 0}"></label>
      </div>
      <button class="ghost sm" data-cmd="centerCard">⌖ Về giữa, cỡ 100%</button>
      <div class="row gap wrap">
        <button class="${E.cropping === it.id ? "" : "ghost "}sm" data-cmd="cropMode">${E.cropping === it.id ? "✓ Xong cắt" : "✂ Cắt thẻ"}</button>
        <button class="ghost sm" data-cmd="cropFrame" title="Bỏ phần thẻ tràn ra ngoài màn hình">▣ Cắt vừa khung hình</button>
        ${isCropped(it) ? '<button class="ghost sm" data-cmd="cropReset">↺ Bỏ cắt</button>' : ""}
      </div>
      ${E.cropping === it.id ? '<p class="hint">Kéo cạnh / góc khung đỏ để cắt bớt thẻ, phần mờ là phần bị bỏ. Kéo bên trong để dời thẻ. Esc hoặc "Xong cắt" để thoát.</p>' : ""}
      <p class="hint">Trên khung hình: kéo thẻ để dời (gần giữa sẽ tự hít vào), kéo ô vuông ở góc hoặc lăn chuột trên thẻ để phóng to / thu nhỏ. Mẹo nhấn mạnh: nhân bản thẻ, sửa chữ chỉ còn câu cần nhấn rồi phóng to bản sao.</p>
      <div class="row gap wrap">
        <button class="ghost sm" data-cmd="duplicate" title="Ctrl+D">⧉ Nhân bản thẻ</button>
        <button class="ghost sm" data-cmd="playFrom">▶ Phát từ thẻ này</button>
      </div>`;
  } else if (E.sel.type === "meme") {
    const span = E.tl.memes[it.id];
    html = head("Meme") + `
      <div class="row gap"><img src="${thumbUrl("memes", it.path)}" class="checker" style="width:64px;height:64px;object-fit:contain;border-radius:8px">
        <span class="small muted">${esc(it.path)}<br>dài ${span.full.toFixed(1)}s</span></div>
      <div class="two">
        <label class="field"><span>Bắt đầu (giây)</span><input type="number" data-f="start" min="0" step="0.1" value="${span.start.toFixed(1)}"></label>
        <label class="field"><span>Độ dài (trống = cả meme)</span><input type="number" data-f="duration" min="0.3" max="${span.full}" step="0.1" value="${it.duration ?? ""}"></label>
      </div>
      <p class="hint">Gắn với ${it.anchor.seg ? "thẻ " + (E.P.segments.findIndex((s) => s.id === it.anchor.seg) + 1) + " (đổi thứ tự thẻ thì meme đi theo)" : "đầu video"}</p>
      <label class="field"><span>Vị trí</span></label>${positionGrid(it.position)}
      <label class="field"><span>Kích thước <b>${Math.round(it.size * 100)}%</b></span><input type="range" data-f="size" min="0.15" max="1" step="0.05" value="${it.size}"></label>
      <label class="field"><span>Âm thanh meme <b>${Math.round(it.volume * 100)}%</b></span><input type="range" data-f="volume" min="0" max="1.5" step="0.05" value="${it.volume}"></label>
      <label class="field"><span>Tách nền xanh</span><select data-f="chroma">
        <option value="auto" ${it.chroma === null ? "selected" : ""}>Tự động</option>
        <option value="on" ${it.chroma === true ? "selected" : ""}>Bật</option>
        <option value="off" ${it.chroma === false ? "selected" : ""}>Tắt</option></select></label>`;
  } else if (E.sel.type === "sfx") {
    const span = E.tl.sfx[it.id];
    const segI = E.P.segments.findIndex((s) => s.id === it.anchor.seg);
    html = head("Hiệu ứng âm thanh") + `
      <div class="row gap"><button class="ghost sm" data-cmd="sfxPreview">▶ Nghe thử</button>
        <span class="small muted">🔊 ${esc(sfxName(it.path))}<br>${esc(it.path.split(/[\\/]/)[0].replaceAll("_", " "))} · dài ${span.full.toFixed(1)}s</span></div>
      <div class="two">
        <label class="field"><span>Bắt đầu (giây)</span><input type="number" data-f="start" min="0" step="0.1" value="${span.start.toFixed(1)}"></label>
        <label class="field"><span>Độ dài (trống = cả âm)</span><input type="number" data-f="duration" min="0.1" max="${span.full}" step="0.1" value="${it.duration ?? ""}"></label>
      </div>
      <p class="hint">Gắn với ${segI >= 0 ? `thẻ ${segI + 1} (đổi thứ tự thẻ thì sfx đi theo)` : "đầu video"}</p>
      ${segI >= 0 ? `<div class="row gap wrap">${[["head", "⏮ Đầu thẻ"], ["voice", "🗣 Hết lời đọc"], ["end", "⏭ Cuối thẻ"]]
        .map(([k, l]) => `<button class="ghost sm" data-sfxat="${k}">${l}</button>`).join("")}</div>` : ""}
      <label class="field"><span>Âm lượng <b>${Math.round(it.volume * 100)}%</b></span><input type="range" data-f="volume" min="0" max="2" step="0.05" value="${it.volume}"></label>`;
  } else if (E.sel.type === "text") {
    const span = E.tl.texts[it.id];
    html = head("Chữ trên video") + `
      <label class="field"><span>Nội dung</span><textarea rows="3" data-f="text" placeholder="vd: Đi làm ở Đà Nẵng có gì vui? 🌊">${esc(it.text)}</textarea></label>
      <div class="two">
        <label class="field"><span>Bắt đầu (giây)</span><input type="number" data-f="start" min="0" step="0.1" value="${span.start.toFixed(1)}"></label>
        <label class="field"><span>Độ dài (trống = đến hết)</span><input type="number" data-f="duration" min="0.5" step="0.5" value="${it.duration ?? ""}"></label>
      </div>
      <label class="field"><span>Vị trí</span></label>
      <div class="seg-toggle">${[["top", "Trên"], ["middle", "Giữa"], ["bottom", "Dưới"]].map(([v, l]) => `<button data-tpos="${v}" class="${it.position === v ? "active" : ""}">${l}</button>`).join("")}</div>`;
  } else if (E.sel.type === "music") {
    const cats = [...new Set(state.materials.music.map((m) => m.category))];
    html = head("Nhạc nền") + `
      <label class="field"><span>Bài nhạc</span><select data-f="path">${cats.map((c) => `<optgroup label="${esc(c || "chung")}">${state.materials.music.filter((m) => m.category === c).map((m) =>
        `<option value="${esc(m.path)}" ${m.path === it.path ? "selected" : ""}>${esc(musicName(m))} (${fmtDur(m.duration)})</option>`).join("")}</optgroup>`).join("")}</select></label>
      <div class="two">
        <label class="field"><span>Bắt đầu (giây)</span><input type="number" data-f="mstart" min="0" step="0.5" value="${it.start}"></label>
        <label class="field"><span>Kết thúc (trống = hết video)</span><input type="number" data-f="end" min="0" step="0.5" value="${it.end ?? ""}"></label>
      </div>
      <div class="row gap wrap">
        <button class="ghost sm" data-cmd="musicPreview">▶ Nghe thử bài này</button>
        <button class="ghost sm" data-cmd="musicLib">🎵 Chọn trong thư viện nhạc</button>
      </div>
      <label class="field"><span>Âm lượng <b>${Math.round(it.volume * 100)}%</b></span><input type="range" data-f="volume" min="0" max="1" step="0.01" value="${it.volume}"></label>
      <p class="hint">Nhạc ngắn hơn đoạn sẽ tự lặp lại. Thêm nhiều đoạn nhạc bằng nút "+ Nhạc".</p>`;
  } else if (E.sel.type === "bg") {
    html = head("Video nền", false) + `
      <p class="hint">Chỉ lấy một đoạn dài bằng video, bắt đầu từ giây bạn chọn.</p>
      <div class="two">
        <label class="field"><span>Lấy từ giây</span><input type="number" data-f="bgstart" min="0" step="1" value="${E.P.background.start}"></label>
        <label class="field"><span>&nbsp;</span><button class="ghost" data-cmd="rerollBg">🎲 Đoạn khác</button></label>
      </div>
      <div class="thumb-grid">${state.materials.backgrounds.map((b) => `<div class="thumb ${b.path === E.P.background.path ? "on" : ""}" data-bg="${esc(b.path)}" title="${esc(b.name)} (${fmtDur(b.duration)})">
        <img src="${thumbUrl("backgrounds", b.path)}" loading="lazy"><span class="cap">${esc(b.name)}</span></div>`).join("")}</div>`;
  }
  el.innerHTML = `<div class="insp">${html}</div>`;
}

export function initInspectorEvents() {
  const insp = $("#inspector");
  insp.addEventListener("input", (e) => {
    const f = e.target.dataset.f;
    if (!f || !E.P) return;
    const raw = e.target.value;
    const num = raw === "" ? null : parseFloat(raw);
    const it = E.sel && findItem(E.sel.type, E.sel.id);
    const live = e.target.tagName === "TEXTAREA" || e.target.type === "number" || e.target.type === "range" || e.target.tagName === "INPUT";

    if (!E.sel) {
      if (f === "publish_at") E.P.publish_at = raw || null;
      else if (f === "watermark") E.P.watermark = raw.trim() ? raw : null;
      else if (f === "voice" || f === "precision") E.P[f] = raw;
      else if (f === "silent") E.P.silent = clamp(num || SILENT, 0.1, 60);
      else E.P[f] = num ?? E.P[f];
      saveDefaults();
    } else if (E.sel.type === "seg") {
      if (f === "hold") it.hold = Math.max(0, num || 0);
      else if (f === "silent") it.silent = num && num > 0 ? clamp(num, 0.1, 60) : null;
      else if (f === "scale") it.scale = clamp(num || 1, 0.2, 5);
      else if (f === "dx" || f === "dy") it[f] = clamp(Math.round(num || 0), -3000, 3000);
      else if (f === "segVoice") it.voice = raw || null;
      else it[f] = raw;
    } else if (E.sel.type === "meme") {
      if (f === "start") it.anchor = anchorAt(Math.max(0, num || 0));
      else if (f === "duration") {
        const old = E.hooks.memeLen?.(it) ?? 0;
        it.duration = num && num > 0 ? num : null;
        E.hooks.adjustHold?.(it, old, E.hooks.memeLen?.(it) ?? 0);
      } else if (f === "chroma") it.chroma = { auto: null, on: true, off: false }[raw];
      else it[f] = num;
    } else if (E.sel.type === "sfx") {
      if (f === "start") it.anchor = anchorAt(Math.max(0, num || 0));
      else if (f === "duration") it.duration = num && num > 0 ? num : null;
      else it[f] = num;
    } else if (E.sel.type === "text") {
      if (f === "start") it.anchor = anchorAt(Math.max(0, num || 0));
      else if (f === "duration") it.duration = num && num > 0 ? num : null;
      else it[f] = raw;
    } else if (E.sel.type === "music") {
      if (f === "path") it.path = raw;
      else if (f === "mstart") it.start = Math.max(0, num || 0);
      else if (f === "end") it.end = num && num > it.start ? num : null;
      else it[f] = num;
      saveDefaults();
    } else if (E.sel.type === "bg" && f === "bgstart") {
      E.P.background.start = Math.max(0, num || 0);
    }

    const b = e.target.closest("label")?.querySelector("b");
    if (b && e.target.type === "range") {
      b.textContent = f === "speed" ? `${(+raw).toFixed(2)}x`
        : f === "gap" ? `${(+raw).toFixed(2)}s`
        : f === "silent" ? `${(+raw).toFixed(1)}s`
        : `${Math.round(raw * 100)}%`;
    }
    changed({ keepInspector: live && e.type === "input", noTts: f === "watermark" });
  });

  insp.addEventListener("change", (e) => {
    if (e.target.tagName === "SELECT") return;
    if (e.target.dataset.f) changed({ noTts: e.target.dataset.f === "watermark" });
  });
  insp.addEventListener("focusin", (e) => {
    if (e.target.dataset.f) snapshot();
  });
  insp.addEventListener("pointerdown", (e) => {
    if (e.target.type === "range") snapshot();
  });

  insp.addEventListener("click", (e) => {
    const t_ = e.target;
    const cmd = t_.closest("[data-cmd]")?.dataset.cmd;
    const it = E.sel && findItem(E.sel.type, E.sel.id);
    if (cmd === "delete") return E.hooks.deleteSelected?.();
    if (cmd === "deselect") return E.hooks.select?.(null);
    if (cmd === "sample") return playSample(t_.closest("button"));
    if (cmd === "playFrom") {
      seek(E.tl.seg[it.id].start);
      return play();
    }
    if (cmd === "rerollBg") return mutate(() => pickBackground(true));
    if (cmd === "duplicate") return E.hooks.duplicateSeg?.(it.id);
    if (cmd === "sfxPreview") return E.hooks.previewAudio?.("sfx", it.path);
    if (cmd === "musicPreview") return E.hooks.previewAudio?.("music", it.path);
    if (cmd === "musicLib") return E.hooks.showLibTab?.("music");
    const at = t_.closest("[data-sfxat]")?.dataset.sfxat;
    if (at && it) {
      const span = E.tl.seg[it.anchor.seg];
      return mutate(() => (it.anchor.offset = round1({ head: 0, voice: span.voice, end: span.end - span.start }[at])));
    }
    if (cmd === "cropMode") return setCropping(E.cropping === it.id ? null : it.id);
    if (cmd === "cropFrame") return cropToFrame(it);
    if (cmd === "cropReset") return mutate(() => (it.crop = [...NO_CROP]), { noTts: true });
    if (cmd === "centerCard") return mutate(() => Object.assign(it, { scale: 1, dx: 0, dy: 0 }), { noTts: true });
    const scale = t_.closest("[data-scale]")?.dataset.scale;
    if (scale && it) return mutate(() => (it.scale = +scale));
    const when = t_.closest("[data-when]")?.dataset.when;
    if (when) return mutate(() => (E.P.publish_at = whenPreset(when)));
    const pos = t_.closest("[data-pos]")?.dataset.pos;
    if (pos && it) return mutate(() => (it.position = pos));
    const tpos = t_.closest("[data-tpos]")?.dataset.tpos;
    if (tpos && it) return mutate(() => (it.position = tpos));
    const theme = t_.closest("[data-theme]")?.dataset.theme;
    if (theme) return mutate(() => { E.P.theme = theme; saveDefaults(); });
    const bg = t_.closest("[data-bg]")?.dataset.bg;
    if (bg) return mutate(() => { E.P.background = { path: bg, start: 0 }; pickBackground(true); });
  });
}
