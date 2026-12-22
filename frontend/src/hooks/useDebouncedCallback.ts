import { useCallback, useEffect, useRef, useState } from "react";

export type SaveState = "idle" | "saving" | "saved" | "error";

export function useDebouncedSave<T>(
  saveFn: (value: T) => Promise<unknown>,
  delayMs = 600
) {
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const timerRef = useRef<number | null>(null);
  const saveFnRef = useRef(saveFn);
  saveFnRef.current = saveFn;

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const scheduleSave = useCallback(
    (value: T) => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      setSaveState("saving");
      timerRef.current = window.setTimeout(async () => {
        try {
          await saveFnRef.current(value);
          setSaveState("saved");
        } catch {
          setSaveState("error");
        }
      }, delayMs);
    },
    [delayMs]
  );

  const flushSave = useCallback(async (value: T) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setSaveState("saving");
    try {
      await saveFnRef.current(value);
      setSaveState("saved");
    } catch {
      setSaveState("error");
      throw new Error("save_failed");
    }
  }, []);

  return { saveState, scheduleSave, flushSave };
}
