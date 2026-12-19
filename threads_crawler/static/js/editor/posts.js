// Quản lý dự án đang làm dở và cột Bài viết trong Trình dựng.
import { $, $$, api, esc, fmt, isSelfThread, replyHtml, showTab, state, store, toast } from "../core.js";
import { pause } from "./stage.js";
import {
  anchored, anchorAt, bgInfo, changed, computeTimeline, defaults, E, mutate,
  pick, POST_COLORS, round1, saveNow, uid,
} from "./state.js";

function newProject() {
  const d = defaults();
  return {
    id: Date.now().toString(36) + uid(),
    name: "",
    post_codes: [],
    posts: {},
    segments: [],
    texts: [],
    memes: [],
    sfx: [],
    music: [],
    background: null,
    voice: d.voice,
    precision: d.precision,
    speed: d.speed,
    gap: d.gap,
    silent: d.silent,
    theme: d.theme,
  };
}

export async function fetchPost(code) {
  if (!E.postCache[code]) E.postCache[code] = await api(`/api/posts/${code}`);
  return E.postCache[code];
}

export function refreshPosts() {
  for (const code of Object.keys(E.postCache)) delete E.postCache[code];
  if (E.P && $("#tab-create").classList.contains("active")) renderPosts();
}

async function buildSegments(items) {
  if (!items.length) return [];
  return api("/api/script", {
    method: "POST",
    body: { items, max_lines: +$("#maxLines").value, with_image: $("#withImage").checked },
  });
}

const authorReplies = (p) => p.replies.filter((r) => isSelfThread(r, p)).map((r) => r.code);

export function pickBackground(keepFile = false) {
  const list = state.materials.backgrounds;
  if (!list.length) return;
  const file = keepFile && E.P.background ? bgInfo(E.P.background.path) || pick(list) : pick(list);
  const need = (E.tl?.total || 60) + 1;
  E.P.background = { path: file.path, start: round1(Math.random() * Math.max(0, file.duration - need)) };
}

function defaultMusic() {
  const d = defaults();
  const cat = d.musicCat || "funny";
  const list = state.materials.music.filter((m) => m.category === cat);
  const file = list.length ? pick(list) : state.materials.music[0];
  if (file) E.P.music = [{ id: uid(), path: file.path, start: 0, end: null, volume: d.musicVolume }];
}

export function removeSegments(pred) {
  const before = computeTimeline();
  const abs = new Map(anchored().map((it) => [it.id, before.at(it.anchor)]));
  const removed = new Set(E.P.segments.filter(pred).map((s) => s.id));
  E.P.segments = E.P.segments.filter((s) => !removed.has(s.id));
  const after = computeTimeline();
  for (const it of anchored()) {
    if (removed.has(it.anchor.seg)) it.anchor = anchorAt(abs.get(it.id), after);
  }
}

export async function createFromPosts(codes) {
  if (!codes.length) return;
  const hadProject = !!E.P;
  await saveNow();
  try {
    const posts = await Promise.all(codes.map(fetchPost));
    const proj = newProject();
    for (const p of posts) {
      proj.post_codes.push(p.code);
      proj.posts[p.code] = { replies: authorReplies(p) };
    }
    proj.segments = await buildSegments(proj.post_codes.map((c) => ({ code: c, reply_codes: proj.posts[c].replies })));
    E.P = proj;
    store.set("projectId", E.P.id);
    E.history = [];
    E.sel = null;
    E.tl = computeTimeline();
    pickBackground();
    defaultMusic();
    E.t = 0;
    changed({ posts: true });
    showTab("create");
    E.hooks.fitZoom?.();
    if (hadProject) toast("Dự án trước đã được lưu trong 📁 Dự án");
  } catch (e) {
    toast(e.message, true);
  }
}

export async function addPosts(codes) {
  if (!E.P) return createFromPosts(codes);
  const fresh = codes.filter((c) => !E.P.post_codes.includes(c));
  if (!fresh.length) return showTab("create");
  try {
    const posts = await Promise.all(fresh.map(fetchPost));
    const segs = await buildSegments(posts.map((p) => ({ code: p.code, reply_codes: authorReplies(p) })));
    mutate(() => {
      for (const p of posts) {
        E.P.post_codes.push(p.code);
        E.P.posts[p.code] = { replies: authorReplies(p) };
      }
      E.P.segments.push(...segs);
    }, { posts: true });
    showTab("create");
    toast(`Đã thêm ${posts.length} bài vào cuối timeline`);
  } catch (e) {
    toast(e.message, true);
  }
}

export function showEditor() {
  if (!E.P) loadProjects();
  $("#createEmpty").classList.toggle("hidden", !!E.P);
  $("#editor").classList.toggle("hidden", !E.P);
  if (E.P) $("#pName").value = E.P.name || "";
}

export async function openProject(id) {
  await saveNow();
  try {
    const proj = await api(`/api/projects/${id}`);
    proj.id = id;
    proj.sfx ||= [];
    pause();
    E.P = proj;
    store.set("projectId", id);
    E.history = [];
    E.sel = null;
    E.t = 0;
    E.dirty = false;
    $("#saveStatus").textContent = "";
    E.hooks.onShow?.();
    E.hooks.fitZoom?.();
  } catch (e) {
    toast(e.message, true);
    loadProjects();
  }
}

export async function closeProject(msg) {
  await saveNow();
  pause();
  E.P = null;
  E.sel = null;
  store.set("projectId", null);
  showEditor();
  if (msg) toast(msg);
}

const fmtWhen = (iso) => {
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d) / 60000);
  const rel = mins < 1 ? "vừa xong" : mins < 60 ? `${mins} phút trước` : mins < 1440 ? `${Math.round(mins / 60)} giờ trước` : `${Math.round(mins / 1440)} ngày trước`;
  return `${d.toLocaleString("vi-VN", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} · ${rel}`;
};

export async function loadProjects() {
  let list = [];
  try {
    list = await api("/api/projects");
  } catch (e) {
    return toast(e.message, true);
  }
  $("#projectList").innerHTML = list.length ? list.map((p) => `
    <div class="project-card" data-project="${esc(p.id)}">
      <b>${esc(p.name || (p.usernames.length ? "@" + p.usernames.join(", @") : "Dự án chưa đặt tên"))}</b>
      <p class="snippet">${esc(p.preview || "")}</p>
      <span class="muted small">${p.posts} bài · ${p.segments} thẻ · ${p.memes} meme${p.sfx ? ` · ${p.sfx} sfx` : ""}${p.publish_at ? ` · 🕖 đăng ${esc(p.publish_at.replace("T", " "))}` : ""}</span>
      <span class="when">💾 Lưu lần cuối: ${esc(fmtWhen(p.updated_at))}</span>
      <span class="muted small">Tạo lúc ${esc(new Date(p.created_at).toLocaleString("vi-VN"))}</span>
      <div class="actions">
        <button class="primary sm" data-pact="open">✏️ Chỉnh tiếp</button>
        <button class="ghost danger sm" data-pact="delete">🗑 Xóa</button>
      </div>
    </div>`).join("")
    : '<p class="muted">Chưa có dự án nào đang dở. Vào Kho bài, tick chọn bài rồi bấm "Tạo video".</p>';
}

export async function onProjectListClick(e) {
  const card = e.target.closest("[data-project]");
  if (!card) return;
  const id = card.dataset.project;
  if (e.target.closest("[data-pact=delete]")) {
    if (!confirm("Xóa dự án này? Không khôi phục được.")) return;
    try {
      await api(`/api/projects/${id}`, { method: "DELETE" });
      toast("Đã xóa dự án");
    } catch (err) {
      toast(err.message, true);
    }
    return loadProjects();
  }
  openProject(id);
}

export async function renderPosts() {
  if (!E.P) return;
  const missing = E.P.post_codes.filter((c) => !E.postCache[c]);
  if (missing.length) await Promise.all(missing.map((c) => fetchPost(c).catch(() => null)));

  const panel = $(".ed-posts");
  const panelTop = panel.scrollTop;
  const listTops = Object.fromEntries($$("#edPosts [data-post]").map((el) => [el.dataset.post, $(".replies", el)?.scrollTop || 0]));
  $("#edPosts").innerHTML = E.P.post_codes.map((code, i) => {
    const p = E.postCache[code];
    if (!p) return "";
    const chosen = E.P.posts[code]?.replies || [];
    const open = E.openPost === code;
    const nSeg = E.P.segments.filter((s) => s.post_code === code).length;
    return `<div class="ed-post" data-post="${esc(code)}">
      <div class="ed-post-head" data-act="toggle">
        <span class="dot" style="background:${POST_COLORS[i % POST_COLORS.length]}"></span>
        <div class="who"><b>${i + 1}. @${esc(p.username)}</b><span class="muted small">❤️ ${fmt(p.like_count)} · ${nSeg} thẻ · ${chosen.length}/${p.replies.length} bình luận</span></div>
        <button class="ghost" data-act="up" title="Đưa lên" ${i === 0 ? "disabled" : ""}>↑</button>
        <button class="ghost" data-act="down" title="Đưa xuống" ${i === E.P.post_codes.length - 1 ? "disabled" : ""}>↓</button>
        <button class="ghost danger" data-act="remove" title="Bỏ bài khỏi video">✕</button>
      </div>
      ${open ? `<div class="ed-post-body">
        <p class="snippet">${esc(p.text)}</p>
        <div class="row gap" style="margin-bottom:6px">
          <button class="ghost sm" data-act="top3">+ Top 3 like</button>
          <button class="ghost sm" data-act="none">Bỏ hết</button>
        </div>
        <div class="replies">${p.replies.length ? p.replies.map((r) => replyHtml(r, p, chosen.indexOf(r.code) + 1)).join("") : '<p class="muted small">Chưa có bình luận đã lưu.</p>'}</div>
      </div>` : ""}
    </div>`;
  }).join("");
  $$("#edPosts [data-post]").forEach((el) => {
    const list = $(".replies", el);
    if (list) list.scrollTop = listTops[el.dataset.post] || 0;
  });
  panel.scrollTop = panelTop;
}

async function toggleReply(postCode, replyCode) {
  const chosen = E.P.posts[postCode].replies;
  if (chosen.includes(replyCode)) {
    return mutate(() => {
      E.P.posts[postCode].replies = chosen.filter((c) => c !== replyCode);
      removeSegments((s) => s.post_code === postCode && s.code === replyCode);
    }, { posts: true });
  }
  try {
    const segs = (await buildSegments([{ code: postCode, reply_codes: [replyCode] }])).filter((s) => s.code === replyCode);
    const order = E.postCache[postCode].replies.map((r) => r.code);
    const before = new Set([postCode, ...order.slice(0, order.indexOf(replyCode))]);
    mutate(() => {
      E.P.posts[postCode].replies.push(replyCode);
      E.P.posts[postCode].replies.sort((a, b) => order.indexOf(a) - order.indexOf(b));
      let idx = -1;
      E.P.segments.forEach((s, i) => {
        if (s.post_code === postCode && before.has(s.code)) idx = i;
      });
      if (idx < 0) E.P.segments.forEach((s, i) => {
        if (s.post_code === postCode) idx = i;
      });
      E.P.segments.splice(idx + 1, 0, ...segs);
    }, { posts: true });
  } catch (e) {
    toast(e.message, true);
  }
}

export async function onPostsClick(e) {
  const postEl = e.target.closest("[data-post]");
  if (!postEl) return;
  const code = postEl.dataset.post;
  const act = e.target.closest("[data-act]")?.dataset.act;
  const reply = e.target.closest("[data-reply]")?.dataset.reply;
  if (reply) return toggleReply(code, reply);
  if (act === "toggle") {
    E.openPost = E.openPost === code ? null : code;
    return renderPosts();
  }
  if (act === "remove") {
    if (!confirm("Bỏ bài này (và các thẻ của nó) khỏi video?")) return;
    return mutate(() => {
      removeSegments((s) => s.post_code === code);
      E.P.post_codes = E.P.post_codes.filter((c) => c !== code);
      delete E.P.posts[code];
    }, { posts: true });
  }
  if (act === "up" || act === "down") {
    const i = E.P.post_codes.indexOf(code);
    const j = act === "up" ? i - 1 : i + 1;
    return mutate(() => {
      [E.P.post_codes[i], E.P.post_codes[j]] = [E.P.post_codes[j], E.P.post_codes[i]];
      E.P.segments = E.P.post_codes.flatMap((c) => E.P.segments.filter((s) => s.post_code === c));
    }, { posts: true });
  }
  if (act === "top3") {
    const p = E.postCache[code];
    const chosen = E.P.posts[code].replies;
    const add = p.replies.filter((r) => !isSelfThread(r, p) && !r.depth && !chosen.includes(r.code))
      .sort((a, b) => b.like_count - a.like_count).slice(0, 3);
    for (const r of add) await toggleReply(code, r.code);
  }
  if (act === "none") {
    const chosen = [...E.P.posts[code].replies];
    mutate(() => {
      removeSegments((s) => s.post_code === code && s.kind === "reply" && chosen.includes(s.code));
      E.P.posts[code].replies = [];
    }, { posts: true });
  }
}

export async function rebuildAll() {
  if (!confirm("Dựng lại tất cả thẻ từ bài viết? Chỉnh sửa chữ/lời đọc trên thẻ sẽ mất.")) return;
  try {
    const segs = await buildSegments(E.P.post_codes.map((c) => ({ code: c, reply_codes: E.P.posts[c].replies })));
    mutate(() => {
      const abs = new Map(anchored().map((it) => [it.id, E.tl.at(it.anchor)]));
      E.P.segments = segs;
      const after = computeTimeline();
      for (const it of anchored()) it.anchor = anchorAt(abs.get(it.id), after);
    }, { posts: true });
  } catch (e) {
    toast(e.message, true);
  }
}
