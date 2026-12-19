// Điểm vào của Trình dựng video: gắn kết các module con, xuất video và phím tắt.
import { $, api, esc, showTab, store, toast } from "../core.js";
import { pollJobs } from "../jobs.js";
import { initInspectorEvents, renderInspector, updateCardFields } from "./inspector.js";
import {
  addMeme, addMusic, addText, adjustHold, closeMemePreview, deleteSelected,
  duplicateSeg, initLibraryEvents, insertSfx, memeLen, previewAudio,
  renderMemeLib, renderMusicLib, showLibTab, updateMemeHint,
} from "./library.js";
import {
  addPosts, closeProject, createFromPosts, onProjectListClick,
  onPostsClick, pickBackground, rebuildAll, refreshPosts, renderPosts, showEditor,
} from "./posts.js";
import { draw, initStageEvents, pause, play, seek, setCropping, syncMedia } from "./stage.js";
import { computeTimeline, E, flushOnLeave, saveSoon, snapshot, uid, undo } from "./state.js";
import { fitZoom, initTimelineEvents, renderTimeline, select, updatePlayhead } from "./timeline.js";
import { runTts, updateTtsStatus } from "./tts.js";

function askChoice(title, text, choices) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.className = "modal";
    wrap.innerHTML = `<div class="modal-body choice-body">
      <button class="drawer-close" data-v="">✕</button>
      <h3>${esc(title)}</h3>
      ${text ? `<p class="muted">${esc(text)}</p>` : ""}
      <div class="row gap wrap">${choices.map((c, i) => `<button class="${c.cls || "ghost"}" data-i="${i}">${esc(c.label)}</button>`).join("")}</div>
    </div>`;
    const done = (v) => {
      document.removeEventListener("keydown", onKey, true);
      wrap.remove();
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key !== "Escape" && e.key !== "Enter") return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") done(null);
      else document.activeElement?.closest?.(".choice-body [data-i]")?.click();
    };
    wrap.addEventListener("click", (e) => {
      if (e.target === wrap || e.target.closest("[data-v]")) return done(null);
      const i = e.target.closest("[data-i]")?.dataset.i;
      if (i != null) done(choices[+i].value);
    });
    document.addEventListener("keydown", onKey, true);
    document.body.appendChild(wrap);
    wrap.querySelector("[data-i]")?.focus();
  });
}

async function startRender() {
  if (!E.P?.segments.length) return toast("Timeline chưa có thẻ nào", true);
  if (!E.P.background) return toast("Chưa có video nền trong materials/background_videos", true);
  const keep = await askChoice("Xuất video", "Giữ lại bài viết trong Kho bài sau khi xuất?", [
    { label: "📌 Giữ lại bài (vd. để làm phần 2)", value: true, cls: "primary" },
    { label: "🗑 Xóa khỏi kho như bình thường", value: false },
    { label: "Hủy, chưa xuất", value: null },
  ]);
  if (keep === null) return;
  try {
    const job = await api("/api/render", { method: "POST", body: { ...E.P, keep_posts: keep } });
    E.renderJobId = job.id;
    E.renderMsg = "🎬 Đang chờ xuất video...";
    updateTtsStatus();
    toast(`Đã bắt đầu xuất video${keep ? ", bài viết được giữ lại trong kho" : ""}. Xuất xong dự án sẽ tự đóng và xóa khỏi danh sách dở.`);
    pollJobs();
  } catch (e) {
    toast(e.message, true);
  }
}

function onJobs(jobs) {
  const j = E.renderJobId && jobs.find((x) => x.id === E.renderJobId);
  if (!j) return;
  if (j.status === "done" || j.status === "error" || j.status === "cancelled") {
    E.renderJobId = null;
    E.renderMsg = "";
    if (j.status === "done" && j.result?.project_id && j.result.project_id === E.P?.id) {
      E.dirty = false;
      closeProject();
    }
  } else {
    E.renderMsg = `🎬 Xuất video ${Math.round(j.progress * 100)}% — ${j.message}`;
  }
  updateTtsStatus();
}

function onShow() {
  showEditor();
  if (!E.P) return;
  for (const code of Object.keys(E.postCache)) delete E.postCache[code];
  if (!E.P.background) pickBackground();
  E.tl = computeTimeline();
  renderPosts();
  renderInspector();
  renderTimeline();
  syncMedia();
  draw();
  updateTtsStatus();
  clearTimeout(E.ttsTimer);
  E.ttsTimer = setTimeout(runTts, 300);
}

async function init() {
  E.hooks = {
    renderTimeline, renderInspector, renderPosts, syncMedia, draw,
    updateTtsStatus, runTts, updatePlayhead, fitZoom, select,
    updateCardFields, updateMemeHint, renderMusicLib, adjustHold,
    memeLen, deleteSelected, duplicateSeg, addMeme, insertSfx,
    previewAudio, showLibTab, closeProject, onShow,
  };

  const legacy = store.get("project", null);
  if (legacy?.segments) {
    legacy.id ||= Date.now().toString(36) + uid();
    try {
      await api(`/api/projects/${legacy.id}`, { method: "POST", body: legacy });
      store.set("projectId", legacy.id);
      localStorage.removeItem("project");
    } catch {}
  } else {
    localStorage.removeItem("project");
  }

  const id = store.get("projectId", null);
  if (id) {
    try {
      E.P = await api(`/api/projects/${id}`);
      E.P.id = id;
      E.P.sfx ||= [];
    } catch {
      E.P = null;
      store.set("projectId", null);
    }
  }

  $("#zoom").value = E.pps;
  initTimelineEvents();
  initStageEvents();
  initInspectorEvents();
  initLibraryEvents();

  $("#playBtn").onclick = () => (E.playing ? pause() : play());
  $("#zoom").oninput = () => {
    E.pps = +$("#zoom").value;
    store.set("tlZoom", E.pps);
    renderTimeline();
  };
  $("#fitBtn").onclick = fitZoom;
  $("#addText").onclick = addText;
  $("#addMusic").onclick = addMusic;
  $("#undoBtn").onclick = undo;
  $("#renderBtn").onclick = startRender;
  $("#rebuildAll").onclick = rebuildAll;
  $("#addPosts").onclick = () => showTab("library");
  $("#newProject").onclick = () => closeProject();
  $("#projectList").addEventListener("click", onProjectListClick);
  window.addEventListener("beforeunload", flushOnLeave);
  document.addEventListener("visibilitychange", () => document.hidden && flushOnLeave());
  $("#pName").addEventListener("focus", snapshot);
  $("#pName").addEventListener("input", () => {
    E.P.name = $("#pName").value;
    saveSoon();
  });
  $("#edPosts").addEventListener("click", onPostsClick);

  document.addEventListener("keydown", (e) => {
    if (!$("#memeModal").classList.contains("hidden")) {
      if (e.key === "Escape") closeMemePreview();
      if (e.key === "Enter") $("#memeInsert").click();
      return;
    }
    if (!E.P || !$("#tab-create").classList.contains("active")) return;
    if (e.target.closest("input, textarea, select")) return;
    if (e.key === "Escape" && E.cropping) {
      setCropping(null);
    } else if (e.code === "Space") {
      e.preventDefault();
      E.playing ? pause() : play();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      deleteSelected();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
      e.preventDefault();
      if (E.sel?.type === "seg") duplicateSeg(E.sel.id);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      undo();
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      seek(E.t + (e.key === "ArrowLeft" ? -1 : 1));
    }
  });

  window.addEventListener("resize", () => renderTimeline());
}

export const Editor = {
  init,
  onShow,
  onJobs,
  pause,
  createFromPosts,
  addPosts,
  refreshPosts,
  renderMemeLib,
  redraw: () => {
    if (E.P) {
      draw();
      if (!E.sel) renderInspector();
    }
  },
  hasProject: () => !!E.P,
  hasPost: (code) => !!E.P?.post_codes.includes(code),
};
