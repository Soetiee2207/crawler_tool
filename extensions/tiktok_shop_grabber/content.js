/* ISOLATED-world collector: aggregates MAIN-world payloads, adds DOM fallback, talks to Popup. */
(() => {
  if (window.__AFF_GRABBER_CONTENT_INIT__) return;
  window.__AFF_GRABBER_CONTENT_INIT__ = true;

  const state = {
    product_url: location.href,
    product_name: "",
    confirmed_price_today: "",
    shop_facts: [],
    reviewsById: new Map(),
  };

  function resetIfUrlChanged() {
    const cleanCur = location.href.split("#")[0];
    const cleanOld = (state.product_url || "").split("#")[0];
    if (cleanCur !== cleanOld) {
      state.product_url = location.href;
      state.product_name = "";
      state.confirmed_price_today = "";
      state.shop_facts = [];
      state.reviewsById.clear();
    }
  }

  function mergeIncoming(data) {
    if (!data || typeof data !== "object") return;
    resetIfUrlChanged();

    if (data.product_name && !state.product_name) {
      state.product_name = String(data.product_name).trim().slice(0, 160);
    }
    if (data.confirmed_price_today && !state.confirmed_price_today) {
      state.confirmed_price_today = String(data.confirmed_price_today).trim().slice(0, 60);
    }
    if (Array.isArray(data.shop_facts)) {
      for (const f of data.shop_facts) {
        const s = String(f || "").trim();
        if (s.length >= 4 && !state.shop_facts.includes(s) && state.shop_facts.length < 30) {
          state.shop_facts.push(s);
        }
      }
    }
    if (Array.isArray(data.reviews)) {
      for (const rev of data.reviews) {
        if (!rev || !rev.review_id) continue;
        const rid = String(rev.review_id);
        const existing = state.reviewsById.get(rid);
        if (!existing) {
          state.reviewsById.set(rid, {
            review_id: rid,
            author_name: rev.author_name || "",
            author_handle: rev.author_handle || "",
            rating: rev.rating ?? null,
            text: rev.text || "",
            media: Array.isArray(rev.media) ? [...rev.media] : [],
          });
        } else {
          if (!existing.author_name && rev.author_name) existing.author_name = rev.author_name;
          if (!existing.author_handle && rev.author_handle) existing.author_handle = rev.author_handle;
          if (existing.rating == null && rev.rating != null) existing.rating = rev.rating;
          if (!existing.text && rev.text) existing.text = rev.text;
          const seen = new Set(existing.media.map((m) => m.url));
          for (const m of rev.media || []) {
            if (m && m.url && !seen.has(m.url)) {
              existing.media.push(m);
              seen.add(m.url);
            }
          }
        }
      }
    }
  }

  function runDomFallback() {
    resetIfUrlChanged();
    if (!state.product_name) {
      const h1 = document.querySelector("h1");
      const title = (h1 && h1.innerText) || document.title || "";
      if (title.trim()) state.product_name = title.trim().slice(0, 160);
    }
    if (!state.confirmed_price_today) {
      const bodyText = (document.body && document.body.innerText) || "";
      const pm = bodyText.match(/(?:[\d.,]+\s?(?:đ|₫|VND))/i);
      if (pm) state.confirmed_price_today = pm[0].trim();
    }

    // DOM review fallback (only used if API didn't give reviews or to supplement missing cards)
    const cards = Array.from(
      document.querySelectorAll('[class*="review-item"], [class*="review_item"], [data-e2e*="review"]')
    ).slice(0, 30);

    cards.forEach((el, idx) => {
      const text = ((el.innerText || "").trim()).slice(0, 600);
      const media = [];
      const seen = new Set();

      el.querySelectorAll("video, video source").forEach((v) => {
        const u = v.currentSrc || v.src || v.getAttribute("src") || "";
        const poster = v.poster || "";
        if (/^https?:\/\//i.test(u) && !seen.has(u)) {
          seen.add(u);
          media.push({ type: "video", url: u, poster_url: /^https?:\/\//i.test(poster) ? poster : "" });
        } else if (/^https?:\/\//i.test(poster) && !seen.has(poster)) {
          // If <video> is blob:, still preserve poster image as fallback
          seen.add(poster);
          media.push({ type: "image", url: poster, poster_url: "" });
        }
      });

      el.querySelectorAll("img").forEach((im) => {
        const u = im.currentSrc || im.src || "";
        if (
          /^https?:\/\//i.test(u) &&
          !/avatar|icon|logo|emoji|badge/i.test(u) &&
          (im.naturalWidth === 0 || im.naturalWidth >= 140) &&
          !seen.has(u)
        ) {
          seen.add(u);
          media.push({ type: "image", url: u, poster_url: "" });
        }
      });

      if (text.length >= 15 || media.length > 0) {
        const rid = `dom_${idx + 1}`;
        if (!state.reviewsById.has(rid) && state.reviewsById.size < 60) {
          const authorEl = el.querySelector('[class*="name"], [class*="user"], [class*="author"]');
          const authorName = authorEl ? (authorEl.innerText || "").trim().slice(0, 60) : "";
          state.reviewsById.set(rid, {
            review_id: rid,
            author_name: authorName,
            author_handle: "",
            rating: null,
            text,
            media,
          });
        }
      }
    });
  }

  function buildPayload() {
    runDomFallback();
    const reviews = Array.from(state.reviewsById.values());
    let videoCount = 0;
    let imageCount = 0;
    for (const r of reviews) {
      for (const m of r.media || []) {
        if (m.type === "video") videoCount++;
        else imageCount++;
      }
    }
    return {
      payload: {
        product_url: location.href,
        product_name: state.product_name || document.title.slice(0, 120),
        confirmed_price_today: state.confirmed_price_today,
        shop_facts: state.shop_facts,
        reviews,
      },
      summary: {
        product_name: state.product_name || document.title.slice(0, 120),
        confirmed_price_today: state.confirmed_price_today,
        fact_count: state.shop_facts.length,
        review_count: reviews.length,
        video_count: videoCount,
        image_count: imageCount,
      },
    };
  }

  window.addEventListener("message", (ev) => {
    if (ev.source === window && ev.data && ev.data.source === "AFF_GRABBER_PAYLOAD") {
      mergeIncoming(ev.data.data);
    }
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === "GET_COLLECTED_DATA") {
      window.postMessage({ source: "AFF_GRABBER_RESCAN" }, "*");
      setTimeout(() => {
        sendResponse(buildPayload());
      }, 150);
      return true;
    }
    return false;
  });
})();
