import { useEffect, useState } from "react";
import { Square, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

let sharedAudio: HTMLAudioElement | null = null;
let activeSrc: string | null = null;
const listeners = new Set<() => void>();

function notify() {
  for (const fn of listeners) fn();
}

export function stopSharedAudio() {
  if (sharedAudio) {
    sharedAudio.pause();
    sharedAudio.currentTime = 0;
  }
  activeSrc = null;
  notify();
}

export function toggleSharedAudio(src: string) {
  if (activeSrc === src && sharedAudio && !sharedAudio.paused) {
    stopSharedAudio();
    return;
  }
  if (!sharedAudio) {
    sharedAudio = new Audio();
    sharedAudio.addEventListener("ended", () => {
      activeSrc = null;
      notify();
    });
    sharedAudio.addEventListener("error", () => {
      activeSrc = null;
      notify();
    });
  }
  sharedAudio.pause();
  sharedAudio.src = src;
  activeSrc = src;
  notify();
  sharedAudio.play().catch(() => {
    activeSrc = null;
    notify();
  });
}

interface AudioPlayButtonProps {
  src: string;
  label?: string;
  title?: string;
  className?: string;
  size?: "icon" | "xs" | "sm";
}

export function AudioPlayButton({
  src,
  label,
  title,
  className,
  size = "icon",
}: AudioPlayButtonProps) {
  const [playing, setPlaying] = useState(activeSrc === src);

  useEffect(() => {
    const sync = () => setPlaying(activeSrc === src);
    listeners.add(sync);
    return () => {
      listeners.delete(sync);
    };
  }, [src]);

  return (
    <Button
      type="button"
      size={size}
      variant={playing ? "default" : "ghost"}
      className={cn(size === "icon" && "h-7 w-7 shrink-0", className)}
      title={title || (playing ? "Dừng phát" : "Nghe thử")}
      onClick={(e) => {
        e.stopPropagation();
        toggleSharedAudio(src);
      }}
    >
      {playing ? <Square className="h-3 w-3" /> : <Volume2 className="h-3.5 w-3.5" />}
      {label && <span>{playing ? "Dừng" : label}</span>}
    </Button>
  );
}
