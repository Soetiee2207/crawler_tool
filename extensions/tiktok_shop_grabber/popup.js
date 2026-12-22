const elName = document.getElementById("prodName");
const elPrice = document.getElementById("prodPrice");
const elReviews = document.getElementById("cntReviews");
const elVideos = document.getElementById("cntVideos");
const elImages = document.getElementById("cntImages");
const elSelect = document.getElementById("targetProduct");
const elCustomIdWrap = document.getElementById("customIdWrap");
const elCustomId = document.getElementById("customProductId");
const elBtnSend = document.getElementById("btnSend");
const elBtnRefresh = document.getElementById("btnRefresh");
const elStatus = document.getElementById("statusBox");

let collectedPayload = null;

function setStatus(msg, isError = false, linkUrl = "") {
  elStatus.className = `status ${isError ? "err" : "ok"}`;
  if (linkUrl) {
    elStatus.innerHTML = `${msg} <a href="${linkUrl}" target="_blank" rel="noreferrer">Mở Affiliate Studio ↗</a>`;
  } else {
    elStatus.textContent = msg;
  }
}

function loadProducts() {
  chrome.runtime.sendMessage({ type: "LIST_PRODUCTS" }, (res) => {
    if (!res || !res.ok || !Array.isArray(res.products)) return;
    elSelect.innerHTML = '<option value="">Tự tạo mới / Tự khớp theo URL</option>';
    for (const p of res.products) {
      const opt = document.createElement("option");
      opt.value = p.product_id;
      opt.textContent = `${p.product_id} — ${p.name || p.product_id}`;
      elSelect.appendChild(opt);
    }
  });
}

function refreshFromTab() {
  elStatus.className = "status";
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    if (!tab || !tab.id) {
      elName.textContent = "Không tìm thấy tab đang mở.";
      return;
    }
    const url = tab.url || "";
    if (!/tiktok\.com|tiktokshop\.com/i.test(url)) {
      elName.textContent = "Hãy mở trang sản phẩm TikTok Shop rồi bấm lại.";
      elBtnSend.disabled = true;
      return;
    }
    chrome.tabs.sendMessage(tab.id, { type: "GET_COLLECTED_DATA" }, (res) => {
      if (chrome.runtime.lastError || !res) {
        elName.textContent = "Hãy tải lại (F5) trang TikTok Shop để Extension bắt dữ liệu.";
        elBtnSend.disabled = true;
        return;
      }
      collectedPayload = res.payload;
      const s = res.summary || {};
      elName.textContent = s.product_name || "(Chưa rõ tên sản phẩm)";
      elPrice.textContent = s.confirmed_price_today ? `Giá: ${s.confirmed_price_today}` : "Chưa bắt được giá";
      elReviews.textContent = String(s.review_count || 0);
      elVideos.textContent = String(s.video_count || 0);
      elImages.textContent = String(s.image_count || 0);
      elBtnSend.disabled = false;
    });
  });
}

elSelect.addEventListener("change", () => {
  elCustomIdWrap.style.display = elSelect.value ? "none" : "block";
});

elBtnRefresh.addEventListener("click", () => {
  loadProducts();
  refreshFromTab();
});

elBtnSend.addEventListener("click", () => {
  if (!collectedPayload) return;
  const chosenPid = elSelect.value || elCustomId.value.trim();
  const body = {
    ...collectedPayload,
    product_id: chosenPid || "",
  };
  elBtnSend.disabled = true;
  elBtnSend.textContent = "Đang gửi...";
  chrome.runtime.sendMessage({ type: "IMPORT_TO_STUDIO", payload: body }, (res) => {
    elBtnSend.disabled = false;
    elBtnSend.textContent = "Gửi sang Affiliate Studio";
    if (!res || !res.ok) {
      setStatus(`Lỗi gửi dữ liệu: ${(res && res.error) || "Không kết nối được localhost:8000"}`, true);
      return;
    }
    const r = res.result || {};
    const actionTxt = r.created ? "Đã tạo mới" : "Đã cập nhật";
    setStatus(
      `${actionTxt} <strong>${r.product_id}</strong> (${r.review_count || 0} review, ${r.media_count || 0} media).`,
      false,
      `${res.baseUrl || "http://127.0.0.1:8000"}/`
    );
    loadProducts();
  });
});

loadProducts();
refreshFromTab();
