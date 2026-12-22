/* MAIN-world passive observer: clones JSON responses from fetch/XHR + scans embedded state.
 * Never alters page requests, never reads blob: URLs as final media URLs.
 */
(() => {
  if (window.__AFF_GRABBER_MAIN_INIT__) return;
  window.__AFF_GRABBER_MAIN_INIT__ = true;

  const MSG_TYPE = "AFF_GRABBER_PAYLOAD";
  const URL_HINTS = /review|comment|pdp|product|shop|item_detail|eval|ecom/i;
  const VIDEO_RE = /\.(?:mp4|m3u8|webm|mov)(?:\?|$)|\/video\/|mime_type=video/i;
  const BAD_IMG_RE = /avatar|emoji|sprite|badge|favicon|logo/i;
  const seenScriptHashes = new Set();

  function safePost(data) {
    try {
      window.postMessage({ source: MSG_TYPE, data }, "*");
    } catch (_) {
      // ignore
    }
  }

  function hashStr(str) {
    let h = 0;
    const len = Math.min(str.length, 4000);
    for (let i = 0; i < len; i++) {
      h = ((h << 5) - h + str.charCodeAt(i)) | 0;
    }
    return `${str.length}:${h}`;
  }

  function isHttpUrl(u) {
    return typeof u === "string" && /^https?:\/\//i.test(u.trim());
  }

  function pickFirstUrl(obj) {
    if (!obj) return "";
    if (typeof obj === "string") return isHttpUrl(obj) ? obj.trim() : "";
    if (Array.isArray(obj)) {
      for (const item of obj) {
        const u = pickFirstUrl(item);
        if (u) return u;
      }
      return "";
    }
    if (typeof obj === "object") {
      const keys = ["url_list", "urls", "main_url", "backup_url", "play_addr", "play_url", "src", "url", "image_url", "thumb_url"];
      for (const k of keys) {
        if (obj[k]) {
          const u = pickFirstUrl(obj[k]);
          if (u) return u;
        }
      }
    }
    return "";
  }

  function extractVideoUrl(v) {
    if (!v || typeof v !== "object") return "";
    for (const k of ["play_url", "play_addr", "download_addr", "video_url", "main_url", "url", "src", "hls_url", "m3u8_url"]) {
      const u = pickFirstUrl(v[k]);
      if (u && !u.startsWith("blob:")) return u;
    }
    if (Array.isArray(v.video_infos)) {
      let mp4 = "";
      let hls = "";
      for (const info of v.video_infos) {
        if (!info || typeof info !== "object") continue;
        const u = pickFirstUrl(info.main_url || info.backup_url || info.url);
        if (!u || u.startsWith("blob:")) continue;
        const fmt = String(info.format || info.video_format || "").toLowerCase();
        if (fmt.includes("mp4") || u.toLowerCase().includes(".mp4")) {
          if (!mp4) mp4 = u;
        } else if (fmt.includes("m3u8") || fmt.includes("hls") || u.toLowerCase().includes(".m3u8")) {
          if (!hls) hls = u;
        } else if (!mp4) {
          mp4 = u;
        }
      }
      return mp4 || hls;
    }
    return "";
  }

  function extractPrice(node) {
    const keys = ["format_price", "price_str", "real_price", "sale_price_format", "min_real_price", "discounted_price"];
    for (const k of keys) {
      const val = node[k];
      if (typeof val === "string" && /\d/.test(val)) return val.trim().slice(0, 60);
      if (val && typeof val === "object") {
        const s = val.price_str || val.format_price || val.real_price || val.price_val;
        if (typeof s === "string" && /\d/.test(s)) return s.trim().slice(0, 60);
      }
    }
    for (const ck of ["price_info", "product_price", "price", "sku_price"]) {
      const val = node[ck];
      if (val && typeof val === "object") {
        const sub = extractPrice(val);
        if (sub) return sub;
      }
    }
    return "";
  }

  function extractMediaFromReview(raw) {
    const media = [];
    const seen = new Set();
    const push = (url, type, posterUrl = "") => {
      if (!isHttpUrl(url) || url.startsWith("blob:") || seen.has(url)) return;
      if (type === "image" && BAD_IMG_RE.test(url)) return;
      seen.add(url);
      media.push({
        type: type === "video" ? "video" : "image",
        url,
        poster_url: isHttpUrl(posterUrl) ? posterUrl : "",
      });
    };

    for (const lk of ["review_media", "media", "medias", "review_media_list", "attachments", "images", "review_images", "photos"]) {
      const arr = raw[lk];
      if (!Array.isArray(arr)) continue;
      for (const entry of arr) {
        if (typeof entry === "string") {
          push(entry, VIDEO_RE.test(entry) ? "video" : "image");
        } else if (entry && typeof entry === "object") {
          const vidObj = entry.video && typeof entry.video === "object" ? entry.video : null;
          const imgObj = entry.image && typeof entry.image === "object" ? entry.image : null;
          const et = String(entry.media_type ?? entry.type ?? "").toLowerCase();
          if (vidObj || et === "2" || et === "video") {
            const vsrc = vidObj || entry;
            const vurl = extractVideoUrl(vsrc);
            const poster = pickFirstUrl(vsrc.cover || vsrc.poster || vsrc.origin_cover || imgObj);
            if (vurl) push(vurl, "video", poster);
          } else {
            const iurl = pickFirstUrl(imgObj || entry);
            if (iurl) push(iurl, VIDEO_RE.test(iurl) ? "video" : "image");
          }
        }
      }
    }

    for (const vk of ["video", "review_video", "videos", "review_videos"]) {
      const val = raw[vk];
      const list = Array.isArray(val) ? val : val ? [val] : [];
      for (const v of list) {
        if (typeof v === "string") {
          push(v, "video");
        } else if (v && typeof v === "object") {
          const vurl = extractVideoUrl(v);
          const poster = pickFirstUrl(v.cover || v.poster || v.origin_cover || v.dynamic_cover);
          if (vurl) push(vurl, "video", poster);
        }
      }
    }
    return media;
  }

  function looksLikeReview(d) {
    const hasId = Boolean(d.review_id || d.comment_id || d.cid);
    const hasText = ["review_text", "review_content", "content", "text"].some((k) => typeof d[k] === "string" && d[k].trim());
    const hasRating = d.review_rating != null || d.rating != null || d.star_level != null || d.score != null;
    const hasMedia = ["review_media", "images", "review_images", "media", "videos", "review_videos"].some(
      (k) => Array.isArray(d[k]) && d[k].length > 0
    );
    const hasAuthor = Boolean(d.reviewer_name || d.user_name || d.author_name || d.display_user || d.user);
    if (hasId && (hasText || hasMedia || hasRating)) return true;
    if (hasRating && hasAuthor && (hasText || hasMedia)) return true;
    return false;
  }

  function parseJsonBlob(root) {
    const out = {
      product_url: location.href,
      product_name: "",
      confirmed_price_today: "",
      shop_facts: [],
      reviews: [],
    };
    const seenFacts = new Set();
    const stack = [root];
    const visited = new Set();
    let steps = 0;

    while (stack.length && steps < 6000) {
      steps++;
      const cur = stack.pop();
      if (!cur || typeof cur !== "object" || visited.has(cur)) continue;
      visited.add(cur);

      if (Array.isArray(cur)) {
        for (let i = 0; i < cur.length; i++) {
          if (cur[i] && typeof cur[i] === "object") stack.push(cur[i]);
        }
        continue;
      }

      // Product name
      if (!out.product_name) {
        const hasProdMarker =
          cur.product_base || cur.product_info || cur.sold_count != null || cur.product_price || cur.price_info || cur.specifications;
        if (hasProdMarker) {
          for (const tk of ["title", "product_name", "name"]) {
            if (typeof cur[tk] === "string" && cur[tk].trim().length >= 6) {
              out.product_name = cur[tk].trim().slice(0, 160);
              break;
            }
          }
        } else if (typeof cur.product_name === "string" && cur.product_name.trim().length >= 6) {
          out.product_name = cur.product_name.trim().slice(0, 160);
        }
      }

      // Price
      if (!out.confirmed_price_today) {
        const p = extractPrice(cur);
        if (p) out.confirmed_price_today = p;
      }

      // Specs / facts
      const specs = cur.specifications || cur.product_properties || cur.attributes;
      if (Array.isArray(specs)) {
        for (const sp of specs.slice(0, 20)) {
          if (!sp || typeof sp !== "object") continue;
          const k = String(sp.name || sp.key || sp.label || "").trim();
          const v = String(sp.value || sp.val || "").trim();
          const line = k && v ? `${k}: ${v}` : v;
          if (line.length >= 4 && !seenFacts.has(line) && out.shop_facts.length < 30) {
            seenFacts.add(line);
            out.shop_facts.push(line.slice(0, 200));
          }
        }
      }
      if (cur.sold_count != null && String(cur.sold_count).trim()) {
        const line = `Đã bán: ${cur.sold_count}`;
        if (!seenFacts.has(line) && out.shop_facts.length < 30) {
          seenFacts.add(line);
          out.shop_facts.push(line);
        }
      }
      const avg = cur.product_rating ?? cur.avg_rating;
      if (avg != null) {
        const n = Number(avg);
        if (n >= 1 && n <= 5) {
          const line = `Đánh giá trung bình: ${n.toFixed(1)}/5`;
          if (!seenFacts.has(line) && out.shop_facts.length < 30) {
            seenFacts.add(line);
            out.shop_facts.push(line);
          }
        }
      }

      // Review
      if (looksLikeReview(cur)) {
        let text = "";
        for (const tk of ["review_text", "review_content", "content", "text"]) {
          if (typeof cur[tk] === "string" && cur[tk].trim()) {
            text = cur[tk].trim().slice(0, 800);
            break;
          }
        }
        const media = extractMediaFromReview(cur);
        if (text || media.length) {
          let authorName = "";
          let authorHandle = "";
          for (const uk of ["reviewer_name", "user_name", "author_name", "nickname"]) {
            if (typeof cur[uk] === "string" && cur[uk].trim()) {
              authorName = cur[uk].trim().slice(0, 80);
              break;
            }
          }
          for (const hk of ["reviewer_handle", "unique_id", "handle", "username"]) {
            if (typeof cur[hk] === "string" && cur[hk].trim()) {
              authorHandle = cur[hk].trim().slice(0, 80);
              break;
            }
          }
          const uobj = cur.user || cur.reviewer || cur.display_user || cur.author;
          if (uobj && typeof uobj === "object") {
            if (!authorName) authorName = String(uobj.nickname || uobj.name || uobj.display_name || "").trim().slice(0, 80);
            if (!authorHandle) authorHandle = String(uobj.unique_id || uobj.handle || uobj.username || "").trim().slice(0, 80);
          }
          if (authorHandle && !authorHandle.startsWith("@") && !authorHandle.includes(" ")) {
            authorHandle = `@${authorHandle}`;
          }

          let rating = null;
          for (const rk of ["review_rating", "rating", "star_level", "score"]) {
            const rv = Number(cur[rk]);
            if (Number.isFinite(rv) && rv >= 1 && rv <= 5) {
              rating = Math.round(rv);
              break;
            }
          }

          const rawId = String(cur.review_id || cur.comment_id || cur.cid || "").trim();
          const rid = rawId || `rev_${hashStr(`${authorName}|${authorHandle}|${text.slice(0, 60)}|${media[0]?.url || ""}`)}`;
          out.reviews.push({
            review_id: rid.slice(0, 64),
            author_name: authorName,
            author_handle: authorHandle,
            rating,
            text,
            media,
          });
        }
      }

      for (const key of Object.keys(cur)) {
        const val = cur[key];
        if (val && typeof val === "object") stack.push(val);
      }
    }

    if (out.product_name || out.confirmed_price_today || out.shop_facts.length || out.reviews.length) {
      safePost(out);
    }
  }

  function handleJsonText(text) {
    if (!text || text.length < 20) return;
    const trimmed = text.trim();
    if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return;
    try {
      parseJsonBlob(JSON.parse(trimmed));
    } catch (_) {
      // ignore invalid JSON
    }
  }

  function scanEmbeddedScripts() {
    try {
      const scripts = document.querySelectorAll(
        'script[type="application/json"], script#__UNIVERSAL_DATA_FOR_REHYDRATION__, script#RENDER_DATA, script#SIGI_STATE'
      );
      scripts.forEach((s) => {
        const raw = s.textContent || "";
        if (raw.length < 40) return;
        const h = hashStr(raw);
        if (seenScriptHashes.has(h)) return;
        seenScriptHashes.add(h);
        try {
          parseJsonBlob(JSON.parse(raw));
        } catch (_) {
          try {
            parseJsonBlob(JSON.parse(decodeURIComponent(raw)));
          } catch (__) {
            // ignore
          }
        }
      });
    } catch (_) {
      // ignore
    }
  }

  // Hook window.fetch passively
  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = function (...args) {
      const reqUrl = typeof args[0] === "string" ? args[0] : (args[0] && args[0].url) || "";
      const p = origFetch.apply(this, args);
      if (URL_HINTS.test(reqUrl)) {
        p.then((resp) => {
          try {
            const ctype = (resp.headers && resp.headers.get("content-type")) || "";
            if (ctype.includes("json") || /\/api\//i.test(reqUrl)) {
              resp.clone().text().then(handleJsonText).catch(() => {});
            }
          } catch (_) {
            // ignore
          }
        }).catch(() => {});
      }
      return p;
    };
  }

  // Hook XMLHttpRequest passively
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__affGrabUrl = String(url || "");
    return origOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    try {
      if (URL_HINTS.test(this.__affGrabUrl || "")) {
        this.addEventListener("load", () => {
          try {
            if (!this.responseType || this.responseType === "text") {
              handleJsonText(this.responseText);
            } else if (this.responseType === "json" && this.response) {
              parseJsonBlob(this.response);
            }
          } catch (_) {
            // ignore
          }
        });
      }
    } catch (_) {
      // ignore
    }
    return origSend.apply(this, args);
  };

  window.addEventListener("message", (ev) => {
    if (ev.source === window && ev.data && ev.data.source === "AFF_GRABBER_RESCAN") {
      scanEmbeddedScripts();
    }
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      scanEmbeddedScripts();
      setTimeout(scanEmbeddedScripts, 2000);
    });
  } else {
    scanEmbeddedScripts();
    setTimeout(scanEmbeddedScripts, 2000);
  }
})();
