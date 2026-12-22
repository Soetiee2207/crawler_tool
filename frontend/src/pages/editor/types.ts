import type { Position } from "@/types";

export const POSITIONS: Position[] = [
  "top-left", "top-center", "top-right",
  "middle-left", "middle-center", "middle-right",
  "bottom-left", "bottom-center", "bottom-right",
];

export type Selection =
  | { type: "seg"; id: string }
  | { type: "meme"; id: string }
  | { type: "sfx"; id: string }
  | { type: "text"; id: string }
  | { type: "music"; id: string }
  | null;
