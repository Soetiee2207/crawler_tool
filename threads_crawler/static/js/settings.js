// Modal cài đặt toàn cục: Watermark & Bộ mã hóa FFmpeg (NVENC / CPU).
import { $, api, state, toast } from "./core.js";

export function initSettings(onChanged) {
  const modal = $("#settingsModal");
  const open = () => {
    $("#cfgWatermark").value = state.config.watermark_text || "";
    $("#cfgEncoder").value = state.config.encoder || "auto";
    $("#cfgNvencStatus").textContent = state.config.nvenc_available
      ? "✓ Phát hiện GPU NVIDIA NVENC (h264_nvenc) sẵn sàng tăng tốc xuất video."
      : "⚠ Không phát hiện GPU NVENC khả dụng — sẽ dùng CPU (libx264).";
    modal.classList.remove("hidden");
  };
  const close = () => modal.classList.add("hidden");

  $("#settingsBtn").onclick = open;
  $("#settingsClose").onclick = $("#settingsCancel").onclick = close;
  modal.onclick = (e) => {
    if (e.target === modal) close();
  };

  $("#settingsSave").onclick = async () => {
    try {
      state.config = await api("/api/config", {
        method: "PUT",
        body: {
          watermark_text: $("#cfgWatermark").value.trim(),
          encoder: $("#cfgEncoder").value,
        },
      });
      toast("Đã lưu cài đặt");
      close();
      onChanged?.();
    } catch (e) {
      toast(e.message, true);
    }
  };
}
