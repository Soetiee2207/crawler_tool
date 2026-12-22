import { useState } from "react";
import { Moon, Power, Settings, Sun } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { AppConfig, JobInfo, VoiceInfo } from "@/types";
import { JobCenterPopover } from "./JobCenterPopover";
import { SettingsDialog } from "./SettingsDialog";

export type WorkspaceMode = "threads" | "affiliate";
export type AppTab = "crawl" | "library" | "review" | "editor" | "affiliate" | "catalog" | "videos";

const THREADS_TABS: { id: AppTab; label: string }[] = [
  { id: "crawl", label: "Crawl" },
  { id: "library", label: "Kho bài" },
  { id: "review", label: "Duyệt AI" },
  { id: "editor", label: "Pre-Export" },
  { id: "videos", label: "Video" },
  { id: "catalog", label: "Tài nguyên" },
];

const AFFILIATE_TABS: { id: AppTab; label: string }[] = [
  { id: "affiliate", label: "Affiliate Studio" },
  { id: "catalog", label: "Tài nguyên" },
];

interface TopbarProps {
  mode: WorkspaceMode;
  onModeChange: (mode: WorkspaceMode) => void;
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  hasActiveProject: boolean;
  jobs: JobInfo[];
  onRefreshJobs: () => void;
  config: AppConfig | null;
  onConfigSaved: (cfg: AppConfig) => void;
  voices: VoiceInfo[];
  dark: boolean;
  onToggleDark: () => void;
}

export function Topbar({
  mode,
  onModeChange,
  activeTab,
  onTabChange,
  hasActiveProject,
  jobs,
  onRefreshJobs,
  config,
  onConfigSaved,
  voices,
  dark,
  onToggleDark,
}: TopbarProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shutdownOpen, setShutdownOpen] = useState(false);

  const tabs = mode === "threads" ? THREADS_TABS : AFFILIATE_TABS;

  async function handleShutdown() {
    try {
      await api.shutdown();
      toast.info("Đã tắt server");
      setTimeout(() => window.close(), 350);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <header className="sticky top-0 z-40 border-b bg-card/95 backdrop-blur-xs">
      <div className="mx-auto flex h-13 max-w-[1440px] items-center justify-between gap-3 px-4">
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-1.5 font-semibold tracking-tight text-sm">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-primary text-primary-foreground text-xs font-bold">
              T
            </span>
            <span className="hidden sm:inline">Studio</span>
          </div>

          <div className="inline-flex items-center rounded-md border bg-muted p-0.5 text-[11px]">
            {(["threads", "affiliate"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onModeChange(m)}
                className={cn(
                  "rounded px-2 py-1 font-medium cursor-pointer transition-all",
                  mode === m ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {m === "threads" ? "Threads" : "Affiliate"}
              </button>
            ))}
          </div>
        </div>

        <nav className="flex items-center gap-1 rounded-lg bg-muted p-1 overflow-x-auto">
          {tabs.map((t) => {
            const showDot = hasActiveProject && (t.id === "review" || t.id === "editor");
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onTabChange(t.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all cursor-pointer whitespace-nowrap",
                  activeTab === t.id
                    ? "bg-card text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <span>{t.label}</span>
                {showDot && <span className="h-1.5 w-1.5 rounded-full bg-primary" title="Đang có dự án mở" />}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-1.5 shrink-0">
          <JobCenterPopover jobs={jobs} onRefreshJobs={onRefreshJobs} />

          <Button variant="ghost" size="icon" onClick={onToggleDark} title={dark ? "Giao diện sáng" : "Giao diện tối"}>
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>

          <Button variant="ghost" size="icon" onClick={() => setSettingsOpen(true)} title="Cài đặt">
            <Settings className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" onClick={() => setShutdownOpen(true)} title="Tắt server">
            <Power className="h-4 w-4 text-muted-foreground hover:text-destructive" />
          </Button>
        </div>
      </div>

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        config={config}
        onConfigSaved={onConfigSaved}
        voices={voices}
      />

      <ConfirmDialog
        open={shutdownOpen}
        onOpenChange={setShutdownOpen}
        title="Tắt server Threads Studio?"
        description="Các tác vụ nền đang chạy sẽ dừng lại."
        confirmLabel="Tắt server"
        onConfirm={handleShutdown}
      />
    </header>
  );
}
