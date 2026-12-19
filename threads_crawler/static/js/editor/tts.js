// Tạo giọng đọc TTS dần ở nền và nghe thử giọng.
import { $, api, fmtDur, toast } from "../core.js";
import { audioKey, changed, E, hasAudio, segVoice } from "./state.js";

export function updateTtsStatus() {
  if (!E.P) return;
  const withText = E.P.segments.filter((s) => s.read_text.trim());
  const ready = withText.filter(hasAudio).length;
  let msg = ready === withText.length
    ? `🎙 Giọng đọc sẵn sàng · ⏱ ${fmtDur(E.tl.total)}`
    : `🎙 Đang tạo giọng đọc ${ready}/${withText.length}${E.modelWarm ? "" : " (lần đầu nạp model ~1 phút)"} · ⏱ ~${fmtDur(E.tl.total)}`;
  if (E.renderJobId) msg = E.renderMsg || msg;
  $("#ttsStatus").textContent = msg;
}

export async function runTts() {
  if (E.ttsBusy || !E.P) return;
  E.ttsBusy = true;
  try {
    for (;;) {
      const s = E.P?.segments.find((x) => x.read_text.trim() && !hasAudio(x));
      if (!s) break;
      const key = audioKey(s);
      E.ttsCurrent = s.id;
      updateTtsStatus();
      E.hooks.renderTimeline?.();
      const r = await api("/api/tts", {
        method: "POST",
        body: { text: s.read_text.trim(), voice: segVoice(s), precision: E.P.precision },
      });
      E.modelWarm = true;
      const seg = E.P?.segments.find((x) => x.id === s.id);
      if (seg && audioKey(seg) === key) seg.audio = { key, url: r.url, duration: r.duration };
      changed({ keepInspector: true, noTts: true });
    }
  } catch (e) {
    toast("Lỗi tạo giọng đọc: " + e.message, true);
  } finally {
    E.ttsBusy = false;
    E.ttsCurrent = null;
    updateTtsStatus();
    E.hooks.renderTimeline?.();
  }
}

export async function playSample(btn) {
  btn.disabled = true;
  btn.textContent = "⏳ Đang tạo...";
  try {
    const text = E.P.segments.find((s) => s.read_text.trim())?.read_text.slice(0, 160)
      || "Xin chào các bạn, đây là giọng đọc thử.";
    const r = await api("/api/tts", {
      method: "POST",
      body: { text, voice: E.P.voice, precision: E.P.precision },
    });
    const a = new Audio(r.url);
    a.playbackRate = E.P.speed;
    a.play();
  } catch (e) {
    toast(e.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = "▶ Nghe thử giọng này";
  }
}
