import { useEffect, useState } from "react";
import { HardDrive, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import type { AppConfig, StorageStats, VoiceInfo } from "@/types";

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: AppConfig | null;
  onConfigSaved: (cfg: AppConfig) => void;
  voices: VoiceInfo[];
}

export function SettingsDialog({ open, onOpenChange, config, onConfigSaved, voices }: SettingsDialogProps) {
  const [form, setForm] = useState<AppConfig | null>(config);
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [cleaning, setCleaning] = useState(false);

  useEffect(() => {
    if (config) setForm(config);
  }, [config]);

  useEffect(() => {
    if (open) {
      api.getStorageStats().then(setStats).catch(() => {});
    }
  }, [open]);

  async function handleSave() {
    if (!form) return;
    try {
      const saved = await api.saveConfig(form);
      onConfigSaved(saved);
      onOpenChange(false);
      toast.success("Đã lưu cài đặt");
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Cài đặt</DialogTitle>
        </DialogHeader>
        {form && (
          <div className="space-y-4 text-sm">
            {/* Group 1: Export */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Xuất video
                </span>
                <Badge variant={form.nvenc_available ? "success" : "warning"}>
                  {form.nvenc_available ? "NVENC sẵn sàng" : "Chỉ CPU libx264"}
                </Badge>
              </div>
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
              <div className="space-y-1.5">
                <label className="text-xs font-medium">Giọng đọc mặc định (VieNeu-TTS)</label>
                <NativeSelect
                  value={form.default_voice || ""}
                  onChange={(e) => setForm({ ...form, default_voice: e.target.value })}
                >
                  <option value="">
                    Tự động ({form.resolved_default_voice || voices[0]?.id || "giọng nổi bật đầu tiên"})
                  </option>
                  {voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="flex items-center justify-between rounded-lg border px-3 py-2">
                <span className="text-xs font-medium">Auto Audio Ducking</span>
                <Switch
                  checked={form.auto_ducking}
                  onCheckedChange={(v) => setForm({ ...form, auto_ducking: v })}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex items-center justify-between rounded-lg border px-3 py-2 gap-2">
                  <span className="text-xs font-medium">Chống trùng lặp (Anti-dup)</span>
                  <Switch
                    checked={form.anti_dup_enabled ?? true}
                    onCheckedChange={(v) => setForm({ ...form, anti_dup_enabled: v })}
                  />
                </div>
                <div className="flex items-center justify-between rounded-lg border px-3 py-2 gap-2">
                  <span className="text-xs font-medium">Lật ngang nền (hflip)</span>
                  <Switch
                    checked={form.anti_dup_hflip ?? false}
                    disabled={!(form.anti_dup_enabled ?? true)}
                    onCheckedChange={(v) => setForm({ ...form, anti_dup_hflip: v })}
                  />
                </div>
              </div>
            </div>

            <Separator />

            {/* Group 2: AI Director */}
            <div className="space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                AI Director (agy)
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2 space-y-1">
                  <label className="text-xs font-medium">Model AI</label>
                  <Input
                    value={form.ai_model}
                    onChange={(e) => setForm({ ...form, ai_model: e.target.value })}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Effort</label>
                  <NativeSelect
                    value={form.ai_effort}
                    onChange={(e) => setForm({ ...form, ai_effort: e.target.value as AppConfig["ai_effort"] })}
                    className="h-8 text-xs"
                  >
                    <option value="low">low</option>
                    <option value="medium">medium</option>
                    <option value="high">high</option>
                  </NativeSelect>
                </div>
              </div>
            </div>

            <Separator />

            {/* Group 3: Storage */}
            {stats && (
              <div className="rounded-lg border bg-muted/40 p-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium flex items-center gap-1.5">
                    <HardDrive className="h-3.5 w-3.5" /> Lưu trữ cục bộ ({stats.total_label})
                  </span>
                  <Button size="xs" variant="outline" onClick={handleCleanCache} disabled={cleaning}>
                    <Trash2 className="h-3 w-3" /> Dọn cache ({stats.cache_temp_label})
                  </Button>
                </div>
                <div className="grid grid-cols-3 gap-2 text-[11px] text-muted-foreground">
                  <div>
                    Video: <b className="text-foreground">{stats.videos_label}</b>
                  </div>
                  <div>
                    Kho bài: <b className="text-foreground">{stats.library_label}</b>
                  </div>
                  <div>
                    Model TTS: <b className="text-foreground">{stats.hf_model_label}</b>
                  </div>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Đóng
              </Button>
              <Button onClick={handleSave}>Lưu cài đặt</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
