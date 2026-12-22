import { api, materialThumbUrl } from "@/lib/api";
import type { ComputedTimeline } from "@/lib/timeline";
import type { MaterialsBundle, Project } from "@/types";

export function chromaDraw(
  ctx: CanvasRenderingContext2D,
  off: HTMLCanvasElement,
  octx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  keyHex: string | null | undefined,
  dx: number,
  dy: number,
  dw: number,
  dh: number
) {
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
  if (!keyHex) {
    ctx.drawImage(video, dx, dy, dw, dh);
    return;
  }
  const w = Math.max(2, Math.round(dw));
  const h = Math.max(2, Math.round(dh));
  if (off.width !== w || off.height !== h) {
    off.width = w;
    off.height = h;
  }
  octx.clearRect(0, 0, w, h);
  octx.drawImage(video, 0, 0, w, h);
  const imgData = octx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const kr = parseInt(keyHex.slice(2, 4), 16);
  const kg = parseInt(keyHex.slice(4, 6), 16);
  const kb = parseInt(keyHex.slice(6, 8), 16);
  const threshSq = (0.32 * 255 * 1.7) ** 2;
  for (let i = 0; i < d.length; i += 4) {
    const dr = d[i] - kr;
    const dg = d[i + 1] - kg;
    const db = d[i + 2] - kb;
    if (dr * dr + dg * dg + db * db < threshSq) {
      d[i + 3] = 0;
    }
  }
  octx.putImageData(imgData, 0, 0);
  ctx.drawImage(off, dx, dy, dw, dh);
}

interface DrawStageArgs {
  canvas: HTMLCanvasElement;
  off: HTMLCanvasElement;
  project: Project;
  timeline: ComputedTimeline;
  curT: number;
  bgVideo: HTMLVideoElement | null;
  memeVideos: Map<string, HTMLVideoElement>;
  materials: MaterialsBundle | null;
  cardImgCache: Record<string, HTMLImageElement>;
  defaultWatermark: string;
  onCardLoaded: () => void;
}

export function drawStageFrame({
  canvas,
  off,
  project,
  timeline,
  curT,
  bgVideo,
  memeVideos,
  materials,
  cardImgCache,
  defaultWatermark,
  onCardLoaded,
}: DrawStageArgs) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const octx = off.getContext("2d", { willReadFrequently: true });

  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = "#18181b";
  ctx.fillRect(0, 0, w, h);

  if (bgVideo && bgVideo.readyState >= 2 && bgVideo.videoWidth) {
    const scale = Math.max(w / bgVideo.videoWidth, h / bgVideo.videoHeight);
    const dw = bgVideo.videoWidth * scale;
    const dh = bgVideo.videoHeight * scale;
    ctx.drawImage(bgVideo, (w - dw) / 2, (h - dh) / 2, dw, dh);
  } else if (project.background?.path) {
    const bgImg = new Image();
    bgImg.src = materialThumbUrl("backgrounds", project.background.path);
    if (bgImg.complete) ctx.drawImage(bgImg, 0, 0, w, h);
  }

  const activeMemes = project.memes.filter((m) => {
    const sp = timeline.memes[m.id];
    return sp && curT >= sp.start && curT <= sp.end;
  });

  const hideCard = (project.hide_card_during_meme ?? false) && activeMemes.length > 0;
  const activeSeg = project.segments.find((s, i) => {
    const cur = timeline.segMap[s.id];
    const nxt = project.segments[i + 1] ? timeline.segMap[project.segments[i + 1].id] : null;
    return cur && curT >= cur.start && curT < (nxt ? nxt.start : timeline.total);
  });

  let cardBottomPx: number | null = null;
  if (activeSeg) {
    const cacheKey = JSON.stringify([
      activeSeg.display_text,
      activeSeg.username,
      activeSeg.kind,
      activeSeg.image_path,
      activeSeg.avatar_path,
      project.theme,
    ]);
    const drawCard = (img: HTMLImageElement) => {
      const scaleFactor = (w / 1080) * (activeSeg.scale || 1);
      const cw = img.width * scaleFactor;
      const ch = img.height * scaleFactor;
      const bandTop = (190 / 1920) * h;
      const bandH = ((1080 - 190) / 1920) * h;
      const wmLimit = (1615 / 1920) * h - 4;
      const x = (w - cw) / 2 + (activeSeg.dx || 0) * (w / 1080);
      let y = bandTop + (bandH - ch) / 2 + (activeSeg.dy || 0) * (w / 1080);
      if ((activeSeg.dy || 0) === 0 && y + ch > wmLimit) {
        y = Math.max(20, wmLimit - ch);
      }
      cardBottomPx = y + ch;
      if (!hideCard) ctx.drawImage(img, x, y, cw, ch);
    };
    if (cardImgCache[cacheKey]) {
      drawCard(cardImgCache[cacheKey]);
    } else if (!hideCard) {
      api
        .renderCardBlob(activeSeg, project.theme)
        .then((blob) => {
          const img = new Image();
          img.onload = () => {
            cardImgCache[cacheKey] = img;
            onCardLoaded();
          };
          img.src = URL.createObjectURL(blob);
        })
        .catch(() => {});
    }
  }

  for (const m of activeMemes) {
    const mv = memeVideos.get(m.id);
    const info = materials?.memes.find((x) => x.path === m.path);
    const srcW = info?.width || 668;
    const srcH = info?.height || 380;
    const scale = w / 1080;
    let mw = Math.min(920, Math.max(520, 1080 * (m.size || 0.62))) * scale;
    let mh = mw * (srcH / srcW);
    const minH = 300 * scale;
    if (mh < minH) {
      const candW = minH * (srcW / srcH);
      if (candW <= 920 * scale) {
        mw = candW;
        mh = minH;
      } else {
        mw = 920 * scale;
        mh = mw * (srcH / srcW);
      }
    }
    const wmY = (1615 / 1920) * h;
    const zoneTopBase = (1095 / 1920) * h;
    const zoneBottomBase = (1595 / 1920) * h;
    const availMaxH = cardBottomPx ? Math.max(120 * scale, wmY - 4 - (cardBottomPx + 4)) : 480 * scale;
    const maxH = Math.min(480 * scale, availMaxH);
    if (mh > maxH) {
      mh = maxH;
      mw = mh * (srcW / srcH);
    }
    const [row, col] = (m.position || "bottom-center").split("-");
    const mx = col === "left" ? 12 : col === "center" ? (w - mw) / 2 : w - mw - 12;
    const my =
      row === "top"
        ? (110 / 1920) * h
        : row === "middle"
          ? ((190 + 1080) / 2 / 1920) * h - mh / 2
          : Math.min(
              wmY - mh - 4,
              Math.max(zoneTopBase, cardBottomPx ? cardBottomPx + 4 : zoneTopBase) +
                Math.max(0, zoneBottomBase - Math.max(zoneTopBase, cardBottomPx ? cardBottomPx + 4 : zoneTopBase) - mh) / 2
            );
    const key = m.chroma === false ? null : info?.key || (m.chroma ? "0x00ff00" : null);
    if (mv && mv.readyState >= 2 && octx) {
      chromaDraw(ctx, off, octx, mv, key, mx, my, mw, mh);
    } else {
      const mImg = new Image();
      mImg.src = materialThumbUrl("memes", m.path);
      if (mImg.complete) ctx.drawImage(mImg, mx, my, mw, mh);
    }
  }

  const wmTxt = (project.watermark ?? defaultWatermark).trim();
  if (wmTxt) {
    ctx.font = "bold 9px sans-serif";
    ctx.textAlign = "center";
    const wmY = (1615 / 1920) * h + 9;
    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.lineWidth = 2;
    ctx.strokeText(wmTxt, w / 2, wmY);
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.fillText(wmTxt, w / 2, wmY);
  }

  for (const tx of project.texts) {
    const span = timeline.texts[tx.id];
    if (span && curT >= span.start && curT <= span.end && tx.text.trim()) {
      ctx.font = "bold 14px sans-serif";
      ctx.textAlign = "center";
      const ty = tx.position === "top" ? 36 : tx.position === "middle" ? h / 2 : h - 55;
      ctx.strokeStyle = "black";
      ctx.lineWidth = 3;
      ctx.strokeText(tx.text, w / 2, ty);
      ctx.fillStyle = "white";
      ctx.fillText(tx.text, w / 2, ty);
    }
  }
}
