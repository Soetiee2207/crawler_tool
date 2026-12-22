/* Service worker bridging Popup <-> Local Affiliate Studio API (bypasses page CSP). */
const DEFAULT_BASE = "http://127.0.0.1:8000";

async function getApiBase() {
  try {
    const data = await chrome.storage.local.get(["studioBaseUrl"]);
    return (data.studioBaseUrl || DEFAULT_BASE).replace(/\/+$/, "");
  } catch (_) {
    return DEFAULT_BASE;
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  if (msg.type === "LIST_PRODUCTS") {
    getApiBase()
      .then((base) => fetch(`${base}/api/affiliate/products`))
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((products) => sendResponse({ ok: true, products }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "IMPORT_TO_STUDIO") {
    getApiBase()
      .then((base) =>
        fetch(`${base}/api/affiliate/import-from-extension`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(msg.payload),
        }).then(async (r) => {
          const data = await r.json().catch(() => ({}));
          if (!r.ok) {
            throw new Error(data.detail || `HTTP ${r.status}`);
          }
          return { data, base };
        })
      )
      .then(({ data, base }) => sendResponse({ ok: true, result: data, baseUrl: base }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  return false;
});
