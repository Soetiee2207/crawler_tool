// Tab Crawl: link bài, tài khoản, tài khoản nguồn và gợi ý nguồn.
import { $, $$, api, esc, fmt, state, toast } from "./core.js";
import { pollJobs } from "./jobs.js";

const lines = (sel) => $(sel).value.split("\n").map((s) => s.trim()).filter(Boolean);
const userKey = (s) => (s.match(/@([\w.]+)/)?.[1] ?? s).replace(/^@/, "").toLowerCase();

let sources = { sources: [], suggested: [] };

export function updateCrawlSummary() {
  const parts = [[lines("#crawlUrls").length, "link bài"], [lines("#crawlUsers").length, "tài khoản"]]
    .filter(([n]) => n).map(([n, what]) => `${n} ${what}`);
  $("#crawlSummary").textContent = parts.length ? `Sẽ crawl ${parts.join(", ")}` : "Chưa nhập gì để crawl";
  const users = new Set(lines("#crawlUsers").map(userKey));
  $$("#tab-crawl [data-user]").forEach((c) => c.classList.toggle("added", users.has(c.dataset.user.toLowerCase())));
}

function toggleUser(name, on) {
  const list = lines("#crawlUsers");
  const i = list.findIndex((u) => userKey(u) === name.toLowerCase());
  if (on ?? i < 0) {
    if (i < 0) list.push("@" + name);
  } else {
    list.splice(i, 1);
  }
  $("#crawlUsers").value = list.join("\n");
  updateCrawlSummary();
}

function ago(sqlTime) {
  if (!sqlTime) return "chưa crawl";
  const h = (Date.now() - new Date(sqlTime.replace(" ", "T") + "Z")) / 36e5;
  return h < 1 ? "vừa xong" : h < 24 ? `${Math.floor(h)} giờ trước` : `${Math.floor(h / 24)} ngày trước`;
}

function renderSources() {
  $("#sourceList").innerHTML = sources.sources.length ? `<table class="perf">
    <tr><th>Tài khoản</th><th class="num" title="Bài trong kho (đăng trong 14 ngày)">Trong kho</th>
      <th class="num">Like TB</th><th class="num">Đã làm</th><th>Crawl lần cuối</th><th></th></tr>
    ${sources.sources.map((s) => `<tr>
      <td><span class="chip" data-user="${esc(s.username)}">@${esc(s.username)}</span></td>
      <td class="num">${s.posts} (${s.fresh})</td><td class="num">${s.avg_likes == null ? "–" : fmt(s.avg_likes)}</td>
      <td class="num">${s.used}</td><td class="muted">${ago(s.last_crawled)}</td>
      <td><span class="x" data-unsource="${esc(s.username)}" title="Bỏ khỏi nguồn">✕</span></td></tr>`).join("")}
  </table>` : '<span class="muted small">Chưa có nguồn nào. Thêm tên tài khoản ở trên, chọn từ gợi ý, hoặc bấm 👤+ trên bài trong Kho bài.</span>';

  $("#sourceSuggest").innerHTML = sources.suggested.length
    ? sources.suggested.map((s) => `<span class="chip" data-addsource="${esc(s.username)}"
        title="${s.posts} bài, like TB ${fmt(s.avg_likes)}. Bấm để thêm làm nguồn">+ @${esc(s.username)}<span class="cnt">${s.posts}</span></span>`).join("")
    : '<span class="muted small">Crawl thêm để có gợi ý.</span>';
  updateCrawlSummary();
}

export async function loadSources() {
  try {
    sources = await api("/api/sources");
  } catch {
    return;
  }
  renderSources();
}

export async function addSource(username) {
  try {
    const r = await api("/api/sources", { method: "POST", body: { username } });
    toast(`Đã thêm @${r.username} vào tài khoản nguồn`);
    loadSources();
    return true;
  } catch (e) {
    toast(e.message, true);
  }
}

export async function loadQueries() {
  state.queries = await api("/api/queries");
  const cur = $("#fQuery").value;
  $("#fQuery").innerHTML = '<option value="">Tất cả nguồn</option>'
    + state.queries.map((q) => `<option>${esc(q.query)}</option>`).join("");
  $("#fQuery").value = cur;
}

export function initCrawl() {
  $("#sourceAdd").onclick = async () => {
    const v = $("#sourceInput").value.trim();
    if (v && (await addSource(v))) $("#sourceInput").value = "";
  };
  $("#sourceInput").onkeydown = (e) => {
    if (e.key === "Enter") $("#sourceAdd").click();
  };
  $("#addAllSources").onclick = () => sources.sources.forEach((s) => toggleUser(s.username, true));

  $("#tab-crawl").addEventListener("click", async (e) => {
    const user = e.target.closest("[data-user]");
    if (user) return toggleUser(user.dataset.user);
    const add = e.target.closest("[data-addsource]");
    if (add) return addSource(add.dataset.addsource);
    const un = e.target.closest("[data-unsource]");
    if (un) {
      if (!confirm(`Bỏ @${un.dataset.unsource} khỏi tài khoản nguồn?`)) return;
      await api(`/api/sources/${encodeURIComponent(un.dataset.unsource)}`, { method: "DELETE" });
      return loadSources();
    }
  });
  $("#crawlUrls").oninput = $("#crawlUsers").oninput = updateCrawlSummary;

  $("#startCrawl").onclick = async () => {
    try {
      const job = await api("/api/crawl", {
        method: "POST",
        body: {
          urls: lines("#crawlUrls"),
          users: lines("#crawlUsers"),
          limit: +$("#optLimit").value,
          replies: +$("#optReplies").value,
          expand_pages: +$("#optExpandPages").value,
          branches: +$("#optBranches").value,
          min_likes: +$("#optMinLikes").value,
          min_replies: +$("#optMinReplies").value,
          max_age_days: +$("#optMaxAge").value,
          clean: $("#optClean").checked,
          media: $("#optMedia").checked,
          show_browser: $("#optShow").checked,
        },
      });
      toast(`Đã thêm tác vụ: ${job.title}`);
      pollJobs();
    } catch (e) {
      toast(e.message, true);
    }
  };
}
