// Tiện ích dùng chung, API client, state toàn cục và điều hướng tab.
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const fmt = (n) =>
  (n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "K" : String(n ?? 0)).replace(".0", "");

export const fmtDur = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export async function api(path, opts = {}) {
  const init = { ...opts };
  if (opts.body && typeof opts.body !== "string") {
    init.body = JSON.stringify(opts.body);
    init.headers = { "Content-Type": "application/json" };
  }
  const res = await fetch(path, init);
  if (!res.ok) {
    let msg = res.statusText;
    try {
      const j = await res.json();
      msg = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail);
    } catch {}
    throw new Error(msg);
  }
  const ct = res.headers.get("content-type") || "";
  return ct.includes("json") ? res.json() : res.blob();
}

export function toast(msg, error = false) {
  const el = document.createElement("div");
  el.className = "toast" + (error ? " error" : "");
  el.textContent = msg;
  $("#toasts").append(el);
  setTimeout(() => el.remove(), error ? 8000 : 4000);
}

export const store = {
  get(k, d) {
    try {
      return JSON.parse(localStorage.getItem(k)) ?? d;
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {}
  },
};

export const state = {
  queries: [],
  posts: [],
  postsTotal: 0,
  pick: new Set(),
  materials: { backgrounds: [], music: [], memes: [], sfx: [] },
  voices: [],
  config: { watermark_text: "", encoder: "auto", nvenc_available: false },
};

// Phần tác giả viết tiếp bài (khác tác giả trả lời người bình luận). Dữ liệu cũ chưa có thread_code.
export const isSelfThread = (r, post) => (r.thread_code ? r.thread_code === post.code : r.username === post.username);

export function avatarHtml(p, size = 36) {
  return p.avatar_src
    ? `<img class="avatar" src="${esc(p.avatar_src)}" style="width:${size}px;height:${size}px" alt="">`
    : `<div class="avatar" style="width:${size}px;height:${size}px">${esc(p.username[0]?.toUpperCase())}</div>`;
}

export function mediaThumbsHtml(p) {
  const items = p.media.filter((m) => m.src);
  if (!items.length) return "";
  return `<div class="post-media">${items.map((m) => (m.type === "video"
    ? `<video src="${esc(m.src)}" muted preload="metadata"></video>`
    : `<img src="${esc(m.src)}" loading="lazy">`)).join("")}</div>`;
}

// Cây bình luận theo thứ tự đọc trên Threads: mỗi tầng trả lời thụt vào thêm một nấc (tối đa 6 nấc).
export function replyHtml(r, post, order = 0) {
  const self = isSelfThread(r, post);
  const depth = Math.min(r.depth || 0, 6);
  return `<div class="reply ${order ? "on" : ""} ${depth ? "sub" : ""}" data-reply="${esc(r.code)}"
    style="${depth ? `margin-left:${depth * 18}px` : ""}" ${r.depth > 6 ? `title="Tầng ${r.depth}"` : ""}>
    ${order !== null ? `<div class="order">${order || ""}</div>` : ""}
    <div class="body">
      <b>${esc(r.username)}</b>${self ? '<span class="self">tác giả viết tiếp</span>'
        : r.reply_parent && r.reply_to_username === r.username ? '<span class="self">viết tiếp</span>'
        : r.username === post.username ? '<span class="self">tác giả</span>' : ""}
      ${r.reply_to_username && !self && r.depth ? `<span class="muted small"> → @${esc(r.reply_to_username)}</span>` : ""}
      <span class="muted small"> · ❤️ ${fmt(r.like_count)}</span>
      <p>${esc(r.text)}</p>
      ${mediaThumbsHtml(r)}
    </div></div>`;
}

const VALID_TABS = new Set(["crawl", "library", "create", "videos"]);
const tabHooks = {};

export function registerTabHooks(hooks) {
  Object.assign(tabHooks, hooks);
}

export function showTab(name) {
  const target = VALID_TABS.has(name) ? name : "crawl";
  $$(".tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === target));
  $$(".tab").forEach((t) => t.classList.toggle("active", t.id === "tab-" + target));
  if (target === "library") tabHooks.loadPosts?.();
  if (target === "videos") tabHooks.loadVideos?.();
  if (target === "create") tabHooks.onEditorShow?.();
  else tabHooks.onEditorPause?.();
  tabHooks.updatePickBar?.();
  store.set("tab", target);
}

export function initTabs() {
  $$(".tabs button").forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
  document.addEventListener("click", (e) => {
    const g = e.target.closest("[data-goto]");
    if (g) showTab(g.dataset.goto);
  });
}
