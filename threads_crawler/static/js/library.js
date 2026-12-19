// Tab Kho bài: lọc, tìm kiếm, yêu thích, xem chi tiết và chọn nhiều bài tạo video.
import { $, $$, api, avatarHtml, esc, fmt, replyHtml, state, toast } from "./core.js";
import { addSource, loadQueries } from "./crawl.js";

let postsOffset = 0;
let starredOnly = false;
let postsSeq = 0;
let editorApi = null;

const starBtn = (p) => `<button class="star ${p.starred ? "on" : ""}" data-act="star"
  title="${p.starred ? "Bỏ khỏi yêu thích" : "Lưu vào yêu thích để làm content sau"}">${p.starred ? "★" : "☆"}</button>`;

function updateStarFilter(n) {
  $("#fStarred").classList.toggle("on", starredOnly);
  $("#fStarred").textContent = `${starredOnly ? "★" : "☆"} Yêu thích (${n})`;
}

function postCardHtml(p) {
  const imgs = p.media.filter((m) => m.src && m.type === "image").slice(0, 4);
  const picked = state.pick.has(p.code);
  const inVideo = editorApi?.hasPost(p.code);
  return `<div class="post-card ${picked ? "picked" : ""}" data-code="${esc(p.code)}">
    <label class="pick"><input type="checkbox" data-act="pick" ${picked ? "checked" : ""}> Chọn</label>
    <div class="post-head">${avatarHtml(p)}
      <div class="who"><b>${esc(p.username)}${p.user_verified ? " ✔️" : ""}</b>
        <span class="muted small">${p.published_at ? new Date(p.published_at).toLocaleDateString("vi-VN") : ""}</span></div>
      ${starBtn(p)}
    </div>
    <div class="post-text">${esc(p.text)}</div>
    ${imgs.length ? `<div class="post-media">${imgs.map((m) => `<img src="${esc(m.src)}" loading="lazy">`).join("")}</div>` : ""}
    <div class="stats"><span>❤️ ${fmt(p.like_count)}</span><span>💬 ${fmt(p.reply_count)}</span><span>📥 ${p.saved_replies} đã lưu</span></div>
    <div class="tags">
      <span class="tag">🔎 ${esc(p.query)}</span>
      ${inVideo ? '<span class="tag ok">● trong video đang làm</span>' : ""}
    </div>
    <div class="post-actions">
      <button class="primary" data-act="make">🎬 Làm video</button>
      <button data-act="view">Xem</button>
      <a href="${esc(p.url)}" target="_blank" rel="noopener"><button>Threads ↗</button></a>
      <button data-act="follow" title="Thêm @${esc(p.username)} vào tài khoản nguồn">👤+</button>
      <button class="danger" data-act="del" title="Xóa">🗑</button>
    </div>
  </div>`;
}

export async function loadPosts(append = false) {
  if (!append) postsOffset = 0;
  const seq = ++postsSeq;
  const params = new URLSearchParams({ sort: $("#fSort").value, limit: 30, offset: postsOffset });
  if (starredOnly) params.set("starred", "true");
  for (const [k, id] of [["query", "#fQuery"], ["q", "#fSearch"]]) {
    if ($(id).value) params.set(k, $(id).value);
  }
  const { items, total, starred } = await api("/api/posts?" + params);
  if (seq !== postsSeq) return;
  state.posts = append ? [...state.posts, ...items] : items;
  state.postsTotal = total;
  postsOffset = state.posts.length;
  $("#postsCount").textContent = `${total} bài`;
  updateStarFilter(starred);
  $("#postsGrid").innerHTML = state.posts.length
    ? state.posts.map(postCardHtml).join("")
    : starredOnly
      ? '<div class="empty panel muted">Chưa có bài yêu thích nào. Bấm ☆ trên bài để lưu lại làm content sau.</div>'
      : '<div class="empty panel muted">Chưa có bài nào. Sang tab Crawl để lấy dữ liệu.</div>';
  $("#loadMore").classList.toggle("hidden", state.posts.length >= total);
}

async function toggleStar(code, btn) {
  const post = state.posts.find((p) => p.code === code);
  const on = !post?.starred;
  try {
    const r = await api(`/api/posts/${code}/star`, { method: "PUT", body: { starred: on } });
    if (post) post.starred = on;
    if (starredOnly && !on) return loadPosts();
    btn.outerHTML = starBtn({ starred: on });
    updateStarFilter(r.starred);
    toast(on ? "⭐ Đã thêm vào Yêu thích" : "Đã bỏ khỏi Yêu thích");
  } catch (e) {
    toast(e.message, true);
  }
}

export function updatePickBar() {
  const n = state.pick.size;
  const show = n > 0 && $("#tab-library").classList.contains("active");
  $("#pickBar").classList.toggle("hidden", !show);
  $("#pickCount").textContent = `Đã chọn ${n} bài`;
  $("#pickAdd").classList.toggle("hidden", !editorApi?.hasProject());
}

async function openDrawer(code) {
  const p = await api(`/api/posts/${code}`);
  $("#drawerContent").innerHTML = `
    <div class="post-head">${avatarHtml(p, 44)}<div class="who"><b>${esc(p.username)}</b>
      <span class="muted small">❤️ ${fmt(p.like_count)} · 💬 ${fmt(p.reply_count)}</span></div></div>
    <p style="white-space:pre-wrap">${esc(p.text)}</p>
    <div class="post-media">${p.media.filter((m) => m.src).map((m) => (m.type === "video"
      ? `<video src="${esc(m.src)}" controls style="height:200px"></video>`
      : `<img src="${esc(m.src)}" style="height:200px">`)).join("")}</div>
    <h3>${p.replies.length} bình luận đã lưu</h3>
    <div class="replies" style="max-height:none">${p.replies.map((r) => replyHtml(r, p, null)).join("")}</div>
    <button class="primary big" id="drawerMake">🎬 Làm video từ bài này</button>`;
  $("#drawerMake").onclick = () => {
    $("#drawer").classList.add("hidden");
    editorApi?.createFromPosts([p.code]);
  };
  $("#drawer").classList.remove("hidden");
}

export function initLibrary(editor) {
  editorApi = editor;

  $("#fStarred").onclick = () => {
    starredOnly = !starredOnly;
    loadPosts();
  };

  $("#clearPosts").onclick = async () => {
    if (!confirm("Xóa TẤT CẢ bài trong kho (kèm bình luận, ảnh/video)?\nBài đã lưu Yêu thích ★ sẽ được giữ lại.")) return;
    try {
      const { deleted } = await api("/api/posts", { method: "DELETE" });
      state.pick.clear();
      updatePickBar();
      await loadQueries();
      loadPosts();
      toast(`Đã xóa ${deleted} bài, giữ lại bài yêu thích.`);
    } catch (e) {
      toast(e.message, true);
    }
  };

  $("#postsGrid").onclick = async (e) => {
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const card = btn.closest("[data-code]");
    const code = card.dataset.code;
    if (btn.dataset.act === "pick") {
      btn.checked ? state.pick.add(code) : state.pick.delete(code);
      card.classList.toggle("picked", btn.checked);
      updatePickBar();
    }
    if (btn.dataset.act === "star") return toggleStar(code, btn);
    if (btn.dataset.act === "make") editorApi?.createFromPosts([code]);
    if (btn.dataset.act === "view") openDrawer(code);
    if (btn.dataset.act === "follow") addSource(state.posts.find((p) => p.code === code).username);
    if (btn.dataset.act === "del" && confirm("Xóa bài này và bình luận của nó khỏi kho?")) {
      await api(`/api/posts/${code}`, { method: "DELETE" });
      state.pick.delete(code);
      loadPosts();
      updatePickBar();
    }
  };

  for (const id of ["#fQuery", "#fSort"]) $(id).onchange = () => loadPosts();
  let searchTimer;
  $("#fSearch").oninput = () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadPosts(), 300);
  };
  $("#loadMore").onclick = () => loadPosts(true);

  $("#pickClear").onclick = () => {
    state.pick.clear();
    $$("#postsGrid .post-card").forEach((c) => {
      c.classList.remove("picked");
      $("[data-act=pick]", c).checked = false;
    });
    updatePickBar();
  };
  $("#pickCreate").onclick = () => {
    const codes = [...state.pick];
    state.pick.clear();
    editorApi?.createFromPosts(codes);
  };
  $("#pickAdd").onclick = () => {
    const codes = [...state.pick];
    state.pick.clear();
    editorApi?.addPosts(codes);
  };

  $("#drawerClose").onclick = () => $("#drawer").classList.add("hidden");
  $("#drawer").onclick = (e) => {
    if (e.target.id === "drawer") $("#drawer").classList.add("hidden");
  };
}
