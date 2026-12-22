import { useCallback, useState } from "react";

const MAX_HISTORY = 30;

export function useUndoStack<T>() {
  const [past, setPast] = useState<T[]>([]);
  const [future, setFuture] = useState<T[]>([]);

  const push = useCallback((snapshot: T) => {
    setPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), snapshot]);
    setFuture([]);
  }, []);

  const undo = useCallback(
    (current: T): T | null => {
      if (!past.length) return null;
      const previous = past[past.length - 1];
      setPast((prev) => prev.slice(0, -1));
      setFuture((prev) => [current, ...prev.slice(0, MAX_HISTORY - 1)]);
      return previous;
    },
    [past]
  );

  const redo = useCallback(
    (current: T): T | null => {
      if (!future.length) return null;
      const next = future[0];
      setFuture((prev) => prev.slice(1));
      setPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), current]);
      return next;
    },
    [future]
  );

  const clear = useCallback(() => {
    setPast([]);
    setFuture([]);
  }, []);

  return {
    push,
    undo,
    redo,
    clear,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
  };
}
