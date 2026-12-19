// Quản lý và theo dõi tiến độ tác vụ nền.
import { $, $$, api, esc, toast } from "./core.js";

const seenDone = new Set();
const openJobs = new Set();
let jobsTimer;
let firstPoll = true;
let runningJobId = null;
let hooks = {};

const isActive = (j) => j.status === "queued" || j.status === "running";
const clock = (t) => new Date(t * 1000).toLocaleTimeString("vi-VN", { hour12: false });

function jobStatus(j) {
  if (j.status === "running" && j.cancel_requested) return "Đang dừng…";
  return {
    queued: "Đang chờ",
    running: Math.round(j.progress * 100) + "%",
    done: "✓ Xong",
    error: "✕ Lỗi",
    cancelled: "⏹ Đã dừng",
  }[j.status];
}

function jobDetailHtml(j) {
  const end = j.finished_at || Date.now() / 1000;
  const mins = j.started_at ? Math.max(0, Math.round((end - j.started_at) / 60)) : 0;
  const r = j.result || {};
  const skipped = Object.entries(r.skipped || {}).map(([why, n]) => `${n} ${why}`).join(", ");
  return `<div class="muted">Tạo lúc ${clock(j.created_at)}${j.started_at ? ` · bắt đầu ${clock(j.started_at)} · ${mins} phút` : ""}</div>
    ${j.detail.length ? `<ul>${j.detail.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>` : ""}
    ${j.kind === "crawl" && j.status === "done"
      ? `<div>Kết quả: ${r.posts} bài, ${r.replies} bình luận${skipped ? ` · đã loại ${esc(skipped)}` : ""}</div>
         ${(r.errors || []).map((e) => `<div class="job-msg error">${esc(e)}</div>`).join("")}`
      : ""}
    <div class="job-log">${j.log.map(([t, m]) => `${clock(t)}  ${esc(m)}`).join("\n") || "Chưa chạy"}</div>`;
}

function renderJobs(jobs) {
  const panel = $("#jobsPanel");
  if (!jobs.length) {
    panel.innerHTML = '<p class="muted small">Chưa có tác vụ nào.</p>';
    return;
  }
  panel.querySelector(":scope > p")?.remove();
  const ids = new Set(jobs.map((j) => String(j.id)));
  $$(".job", panel).forEach((el) => ids.has(el.dataset.job) || el.remove());
  jobs.forEach((j, i) => {
    let el = $(`.job[data-job="${j.id}"]`, panel);
    if (!el) {
      el = document.createElement("div");
      el.className = "job";
      el.dataset.job = j.id;
      el.innerHTML = `<div class="job-title" data-togglejob title="Bấm để xem chi tiết"><span class="t"></span><span class="st muted"></span></div>
        <div class="job-msg"></div>
        <div class="job-bar"><div class="progress"><div></div></div>
          <button class="sm danger stop" data-canceljob="${j.id}">⏹ Dừng</button></div>
        <div class="job-detail"></div>`;
    }
    if (panel.children[i] !== el) panel.insertBefore(el, panel.children[i] || null);
    $(".t", el).textContent = j.title;
    $(".st", el).textContent = jobStatus(j);
    const msg = $(".job-msg", el);
    msg.textContent = j.error || j.message;
    msg.classList.toggle("error", j.status === "error");
    $(".job-bar", el).classList.toggle("hidden", !isActive(j));
    $(".progress > div", el).style.width = Math.round(j.progress * 100) + "%";
    $(".stop", el).classList.toggle("hidden-btn", !isActive(j) || j.cancel_requested);
    el.classList.toggle("open", openJobs.has(j.id));
    if (openJobs.has(j.id)) {
      const old = $(".job-log", el);
      const atBottom = !old || old.scrollTop + old.clientHeight >= old.scrollHeight - 4;
      const top = old?.scrollTop;
      $(".job-detail", el).innerHTML = jobDetailHtml(j);
      const log = $(".job-log", el);
      log.scrollTop = atBottom ? log.scrollHeight : top;
    }
  });
}

function renderJobNow(active) {
  const run = active.find((j) => j.status === "running");
  const waiting = active.filter((j) => j.status === "queued").length;
  $("#jobNow").classList.toggle("hidden", !run);
  runningJobId = run?.id ?? null;
  if (!run) return;
  $("#jobNow .t").textContent = `${run.title} — ${run.message}`;
  $("#jobNow .pct").textContent = jobStatus(run);
  $("#jobNow .q").textContent = waiting ? `+${waiting} chờ` : "";
  $("#jobNow .stop").classList.toggle("hidden-btn", run.cancel_requested);
}

async function cancelJob(id) {
  if (!confirm("Dừng tác vụ này? Phần đã crawl xong vẫn được giữ trong kho.")) return;
  try {
    await api(`/api/jobs/${id}/cancel`, { method: "POST" });
    toast("Đang dừng tác vụ… (dừng sau bước hiện tại)");
    pollJobs();
  } catch (err) {
    toast(err.message, true);
  }
}

function onJobFinished(j) {
  if (j.status === "error") return toast(`${j.title}: ${j.error}`, true);
  if (j.status === "cancelled") {
    toast(`Đã hủy: ${j.title}`);
    if (j.kind === "crawl") {
      hooks.loadQueries?.();
      hooks.refreshEditorPosts?.();
    }
    if ($("#tab-library").classList.contains("active")) hooks.loadPosts?.();
    return;
  }
  if (j.kind === "crawl") {
    const r = j.result || {};
    const skipped = Object.entries(r.skipped || {}).map(([why, n]) => `${n} ${why}`).join(", ");
    toast(`Crawl xong: ${r.posts} bài, ${r.replies} bình luận` + (r.errors?.length ? ` (${r.errors.length} lỗi)` : "")
      + (skipped ? `. Đã loại: ${skipped}` : ""));
    hooks.loadQueries?.();
    hooks.loadSources?.();
    hooks.refreshEditorPosts?.();
    if ($("#tab-library").classList.contains("active")) hooks.loadPosts?.();
  } else {
    toast("Đã xuất video! Xem video ở tab Video đã xuất.");
    hooks.loadVideos?.();
    hooks.loadQueries?.();
    if ($("#tab-library").classList.contains("active")) hooks.loadPosts?.();
  }
}

export async function pollJobs() {
  clearTimeout(jobsTimer);
  let jobs = [];
  try {
    jobs = await api("/api/jobs");
  } catch {}
  const active = jobs.filter(isActive);
  $("#jobsBadge").textContent = active.length;
  $("#jobsBadge").classList.toggle("hidden", !active.length);
  renderJobs(jobs);
  renderJobNow(active);
  for (const j of jobs) {
    if (["done", "error", "cancelled"].includes(j.status) && !seenDone.has(j.id)) {
      seenDone.add(j.id);
      if (!firstPoll) onJobFinished(j);
    }
  }
  firstPoll = false;
  hooks.onEditorJobs?.(jobs);
  jobsTimer = setTimeout(pollJobs, active.length ? 1200 : 4000);
}

export function initJobs(callbacks) {
  hooks = callbacks;
  $("#jobsBtn").onclick = (e) => {
    e.stopPropagation();
    $("#jobsPanel").classList.toggle("hidden");
  };
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".jobs-wrap")) $("#jobsPanel").classList.add("hidden");
  });
  $("#jobsPanel").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-canceljob]");
    if (btn) return cancelJob(+btn.dataset.canceljob);
    const head = e.target.closest("[data-togglejob]");
    if (!head) return;
    const id = +head.closest(".job").dataset.job;
    openJobs.has(id) ? openJobs.delete(id) : openJobs.add(id);
    pollJobs();
  });
  $("#jobNow .stop").onclick = () => runningJobId && cancelJob(runningJobId);
  $("#jobNow .t").onclick = (e) => {
    e.stopPropagation();
    if (runningJobId) openJobs.add(runningJobId);
    $("#jobsPanel").classList.remove("hidden");
    pollJobs();
  };
}
