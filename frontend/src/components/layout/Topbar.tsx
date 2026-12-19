import { useEffect, useState } from "react";
import { HardDrive, Loader2, Moon, Power, Settings, Square, Sun, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { NativeSelect } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { AppConfig, JobInfo, StorageStats } from "@/types";

export type AppTab = "crawl" | "library" | "review" | "editor" | "affiliate" | "catalog" | "videos";

const TABS: { id: AppTab; label: string }[] = [
  { id: "crawl", label: "Crawl" },
  { id: "library", label: "Kho bài" },
  { id: "review", label: "Duyệt AI" },
  { id: "editor", label: "Pre-Export" },
  { id: "affiliate", label: "Affiliate" },
  { id: "catalog", label: "Tài nguyên" },
  { id: "videos", label: "Video" },
];

interface TopbarProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  jobs: JobInfo[];
  onRefreshJobs: () => void;
  config: AppConfig | null;
  onConfigSaved: (cfg: AppConfig) => void;
  dark: boolean;
  onToggleDark: () => void;
}

export function Topbar({
  activeTab,
  onTabChange,
  jobs,
  onRefreshJobs,
  config,
  onConfigSaved,
  dark,
  onToggleDark,
}: TopbarProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [form, setForm] = useState<AppConfig | null>(config);
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [cleaning, setCleaning] = useState(false);

  useEffect(() => {
    if (config) setForm(config);
  }, [config]);

  useEffect(() => {
    if (settingsOpen) {
      api.getStorageStats().then(setStats).catch(() => {});
    }
  }, [settingsOpen]);

  const running = jobs.filter((j) => j.status === "running" || j.status === "queued");
  const currentJob = running[0];

  async function handleSaveSettings() {
    if (!form) return;
    try {
      const saved = await api.saveConfig(form);
      onConfigSaved(saved);
      setSettingsOpen(false);
      toast.success("Đã lưu cài đặt");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleCancelJob(id: number) {
    try {
      await api.cancelJob(id);
      onRefreshJobs();
      toast.info("Đã dừng tác vụ");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleCleanCache() {
    setCleaning(true);
    try {
      const res = await api.cleanTempCache();
      toast.success(`Đã dọn ${res.freed_label} cache tạm`);
      setStats(await api.getStorageStats());
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCleaning(false);
    }
  }

  async function handleShutdown() {
    if (!confirm("Tắt server Threads Studio?")) return;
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
        <div className="flex items-center gap-2 font-semibold tracking-tight text-sm shrink-0">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-primary text-primary-foreground text-xs font-bold">
            T
          </span>
          <span>Threads → TikTok</span>
        </div>

        <nav className="flex items-center gap-1 rounded-lg bg-muted p-1 overflow-x-auto">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-medium transition-all cursor-pointer whitespace-nowrap",
                activeTab === t.id
                  ? "bg-card text-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {t.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs">
                {currentJob ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                    <span className="max-w-[130px] truncate">{currentJob.title}</span>
                    <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                      {Math.round(currentJob.progress * 100)}%
                    </Badge>
                  </>
                ) : (
                  <>
                    <span>Tác vụ</span>
                    {jobs.length > 0 && (
                      <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                        {jobs.length}
                      </Badge>
                    )}
                  </>
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 p-3">
              <div className="text-xs font-semibold mb-2">Tác vụ nền</div>
              {jobs.length === 0 ? (
                <div className="py-4 text-center text-xs text-muted-foreground">Chưa có tác vụ nào</div>
              ) : (
                <div className="max-h-72 overflow-y-auto space-y-2">
                  {jobs.slice(0, 10).map((j) => (
                    <div key={j.id} className="rounded-md border p-2 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium truncate">{j.title}</span>
                        <Badge
                          variant={
                            j.status === "done"
                              ? "success"
                              : j.status === "error"
                                ? "destructive"
                                : j.status === "running"
                                  ? "warning"
                                  : "secondary"
                          }
                        >
                          {j.status === "running" ? `${Math.round(j.progress * 100)}%` : j.status}
                        </Badge>
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate">{j.message || j.error}</div>
                      {(j.status === "running" || j.status === "queued") && (
                        <Button
                          variant="ghost"
                          size="xs"
                          className="h-6 text-destructive px-1.5"
                          onClick={() => handleCancelJob(j.id)}
                        >
                          <Square className="h-3 w-3 mr-1" /> Dừng
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </PopoverContent>
          </Popover>

          <Button variant="ghost" size="icon" onClick={onToggleDark} title={dark ? "Giao diện sáng" : "Giao diện tối"}>
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>

          <Button variant="ghost" size="icon" onClick={() => setSettingsOpen(true)} title="Cài đặt">
            <Settings className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" onClick={handleShutdown} title="Tắt server">
            <Power className="h-4 w-4 text-muted-foreground hover:text-destructive" />
          </Button>
        </div>
      </div>

      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cài đặt</DialogTitle>
          </DialogHeader>
          {form && (
            <div className="space-y-4 text-sm">
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Watermark mặc định</label>
                <Input
                  value={form.watermark_text}
                  onChange={(e) => setForm({ ...form, watermark_text: e.target.value })}
                  placeholder="@kenh_cua_ban"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Bộ mã hóa FFmpeg</label>
                  <NativeSelect
                    value={form.encoder}
                    onChange={(e) => setForm({ ...form, encoder: e.target.value as AppConfig["encoder"] })}
                  >
                    <option value="auto">Tự động ({form.nvenc_available ? "NVENC" : "CPU"})</option>
                    <option value="nvenc">GPU NVENC</option>
                    <option value="cpu">CPU libx264</option>
                  </NativeSelect>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Card mặc định</label>
                  <NativeSelect
                    value={form.default_theme}
                    onChange={(e) => setForm({ ...form, default_theme: e.target.value as "light" | "dark" })}
                  >
                    <option value="light">Nền trắng chữ đen</option>
                    <option value="dark">Nền tối chữ trắng</option>
                  </NativeSelect>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Model AI (agy)</label>
                  <Input
                    value={form.ai_model}
                    onChange={(e) => setForm({ ...form, ai_model: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">Reasoning Effort</label>
                  <NativeSelect
                    value={form.ai_effort}
                    onChange={(e) => setForm({ ...form, ai_effort: e.target.value as AppConfig["ai_effort"] })}
                  >
                    <option value="low">low</option>
                    <option value="medium">medium</option>
                    <option value="high">high</option>
                  </NativeSelect>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border px-3 py-2">
                <span className="text-xs font-medium">Auto Audio Ducking</span>
                <Switch
                  checked={form.auto_ducking}
                  onCheckedChange={(v) => setForm({ ...form, auto_ducking: v })}
                />
              </div>

              {stats && (
                <div className="rounded-lg border bg-muted/40 p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium flex items-center gap-1.5">
                      <HardDrive className="h-3.5 w-3.5" /> Dữ liệu cục bộ ({stats.total_label})
                    </span>
                    <Button size="xs" variant="outline" onClick={handleCleanCache} disabled={cleaning}>
                      <Trash2 className="h-3 w-3" /> Dọn cache ({stats.cache_temp_label})
                    </Button>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-[11px] text-muted-foreground">
                    <div>Video: <b className="text-foreground">{stats.videos_label}</b></div>
                    <div>Kho bài: <b className="text-foreground">{stats.library_label}</b></div>
                    <div>Model TTS: <b className="text-foreground">{stats.hf_model_label}</b></div>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setSettingsOpen(false)}>
                  Đóng
                </Button>
                <Button onClick={handleSaveSettings}>Lưu cài đặt</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </header>
  );
}
