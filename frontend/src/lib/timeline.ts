import type { Anchor, MaterialsBundle, MemeItem, MemeTrigger, Project } from "@/types";

export const LEAD_IN = 0.35;
export const TAIL = 0.6;
export const AFTER_TTS_PAD = 0.08;
export const SCENE_TAIL_PAD = 0.15;

export interface ComputedTimeline {
  segMap: Record<string, { start: number; readEnd: number; end: number }>;
  memes: Record<string, { start: number; end: number }>;
  sfx: Record<string, { start: number; end: number }>;
  texts: Record<string, { start: number; end: number }>;
  music: Record<string, { start: number; end: number }>;
  total: number;
  at: (anchor?: Anchor) => number;
}

export function resolveMemeTrigger(m: MemeItem): MemeTrigger {
  if (m.trigger) return m.trigger;
  return (m.anchor.edge || "start") === "end" ? "after_tts" : "start";
}

function clampMemeDur(duration: number | null | undefined, sourceDur: number, lock: boolean): number {
  if (!lock) return Math.min(duration || sourceDur, sourceDur);
  const clamped = Math.max(2.0, Math.min(duration ?? 3.0, 4.0));
  return sourceDur > 0 ? Math.min(sourceDur, clamped) : clamped;
}

export function computeTimeline(
  project: Project,
  ttsDurs: Record<string, { url: string; dur: number }>,
  materials: MaterialsBundle | null
): ComputedTimeline {
  const memeDurs: Record<string, number> = {};
  for (const m of project.memes) {
    const info = materials?.memes.find((x) => x.path === m.path);
    const full = info?.duration || 4.0;
    memeDurs[m.id] = clampMemeDur(m.duration, full, project.lock_meme_duration ?? true);
  }

  const waitMemes = project.wait_for_memes ?? true;
  const segMap: Record<string, { start: number; readEnd: number; end: number }> = {};
  const segReadLen: Record<string, number> = {};
  let cur = LEAD_IN;

  for (const s of project.segments) {
    const key = `${s.voice || project.voice}|${project.precision}|${s.read_text.trim()}`;
    const real = ttsDurs[key]?.dur;
    const readLen = s.read_text.trim()
      ? (real ?? Math.max(1.2, s.read_text.trim().length / 16)) / project.speed
      : (s.silent ?? project.silent);
    const readEnd = cur + readLen;
    segReadLen[s.id] = readLen;
    let end = readEnd + (s.hold || 0);
    if (waitMemes) {
      for (const m of project.memes) {
        if (m.anchor.seg !== s.id) continue;
        const trig = resolveMemeTrigger(m);
        if (trig === "after_tts") {
          const mStart = Math.max(readEnd + AFTER_TTS_PAD, readEnd + AFTER_TTS_PAD + (m.anchor.offset || 0));
          end = Math.max(end, mStart + (memeDurs[m.id] ?? 3) + SCENE_TAIL_PAD);
        } else if (trig === "end") {
          const mStart = Math.max(0, cur + 0.65 * readLen + (m.anchor.offset || 0));
          end = Math.max(end, mStart + (memeDurs[m.id] ?? 3) + SCENE_TAIL_PAD);
        }
      }
    }
    segMap[s.id] = { start: cur, readEnd, end };
    cur = end + project.gap;
  }

  const segEnd = project.segments.length ? cur - project.gap : LEAD_IN;
  const total = Math.max(2, Math.round((segEnd + TAIL) * 1000) / 1000);

  const at = (anchor?: Anchor): number => {
    if (!anchor) return 0;
    let base = 0;
    if (anchor.seg && segMap[anchor.seg]) {
      base = (anchor.edge || "start") === "end" ? segMap[anchor.seg].readEnd + AFTER_TTS_PAD : segMap[anchor.seg].start;
    }
    return Math.max(0, base + (anchor.offset || 0));
  };

  const atMeme = (m: MemeItem): number => {
    const trig = resolveMemeTrigger(m);
    let base = 0;
    if (m.anchor.seg && segMap[m.anchor.seg]) {
      if (trig === "after_tts") {
        const minSt = segMap[m.anchor.seg].readEnd + AFTER_TTS_PAD;
        return Math.max(minSt, minSt + (m.anchor.offset || 0));
      }
      if (trig === "end") base = segMap[m.anchor.seg].start + 0.65 * (segReadLen[m.anchor.seg] || 0);
      else base = segMap[m.anchor.seg].start;
    }
    return Math.max(0, base + (m.anchor.offset || 0));
  };

  const memes: Record<string, { start: number; end: number }> = {};
  for (const m of project.memes) {
    const st = Math.min(total, atMeme(m));
    const segLimit = m.anchor.seg && segMap[m.anchor.seg] ? segMap[m.anchor.seg].end : total;
    const en = Math.min(total, segLimit, st + (memeDurs[m.id] ?? 3));
    memes[m.id] = { start: st, end: Math.max(st, en) };
  }

  const sfx: Record<string, { start: number; end: number }> = {};
  for (const x of project.sfx) {
    const info = materials?.sfx.find((s) => s.path === x.path);
    const full = info?.duration || 1.5;
    const st = Math.min(total, at(x.anchor));
    const segLimit = x.anchor.seg && segMap[x.anchor.seg] ? segMap[x.anchor.seg].end : total;
    const dur = Math.min(x.duration || full, full);
    sfx[x.id] = { start: st, end: Math.max(st, Math.min(total, segLimit, st + dur)) };
  }

  const texts: Record<string, { start: number; end: number }> = {};
  for (const tx of project.texts) {
    const st = Math.min(total, at(tx.anchor));
    texts[tx.id] = { start: st, end: tx.duration ? Math.min(total, st + tx.duration) : total };
  }

  const music: Record<string, { start: number; end: number }> = {};
  for (const mu of project.music) {
    music[mu.id] = { start: Math.min(mu.start, total), end: Math.min(mu.end ?? total, total) };
  }

  return { segMap, memes, sfx, texts, music, total, at };
}
