// Khởi động ứng dụng: tải cấu hình, tài nguyên, gắn sự kiện và mở tab ban đầu.
import { api, initTabs, registerTabHooks, showTab, state, store, toast } from "./core.js";
import { initCrawl, loadQueries, loadSources } from "./crawl.js";
import { Editor } from "./editor/index.js";
import { initJobs, pollJobs } from "./jobs.js";
import { initLibrary, loadPosts, updatePickBar } from "./library.js";
import { initSettings } from "./settings.js";
import { initVideos, loadVideos } from "./videos.js";

window.addEventListener("DOMContentLoaded", async () => {
  try {
    const [, voices, materials, config] = await Promise.all([
      loadQueries(),
      api("/api/voices"),
      api("/api/materials"),
      api("/api/config"),
    ]);
    state.voices = voices;
    state.materials = materials;
    state.config = config;
  } catch (e) {
    toast("Lỗi tải dữ liệu: " + e.message, true);
  }

  registerTabHooks({
    loadPosts,
    loadVideos,
    updatePickBar,
    onEditorShow: Editor.onShow,
    onEditorPause: Editor.pause,
  });

  initTabs();
  initCrawl();
  initLibrary(Editor);
  initVideos();
  initSettings(() => Editor.redraw());
  initJobs({
    loadQueries,
    loadSources,
    loadPosts,
    loadVideos,
    refreshEditorPosts: Editor.refreshPosts,
    onEditorJobs: Editor.onJobs,
  });

  await Editor.init();
  loadSources();
  pollJobs();
  showTab(store.get("tab", "crawl"));
});
