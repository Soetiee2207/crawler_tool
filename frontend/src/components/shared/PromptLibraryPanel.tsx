import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { PromptTemplate, TemplateStage } from "@/types";

const STAGE_LABELS: Record<TemplateStage, string> = {
  pass1: "Pass 1 · Viết nháp",
  pass2: "Pass 2 · Giám khảo",
  style: "Phong cách",
};

interface PromptLibraryPanelProps {
  defaultScope?: string;
}

export function PromptLibraryPanel({ defaultScope = "all" }: PromptLibraryPanelProps) {
  const [templates, setTemplates] = useState<PromptTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [scopeFilter, setScopeFilter] = useState<string>(defaultScope);
  const [stageFilter, setStageFilter] = useState<string>("all");
  const [selectedId, setSelectedId] = useState<string>("");

  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editContent, setEditContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PromptTemplate | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newScope, setNewScope] = useState("threads");
  const [newStage, setNewStage] = useState<TemplateStage>("pass1");
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newContent, setNewContent] = useState("");

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.getPromptTemplates();
      setTemplates(list);
      setSelectedId((prev) => (prev && list.some((t) => t.id === prev) ? prev : list[0]?.id || ""));
    } catch (e) {
      toast.error(`Không tải được kho kịch bản AI: ${(e as Error).message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  const filtered = useMemo(() => {
    return templates.filter((t) => {
      if (scopeFilter !== "all" && t.scope !== scopeFilter) return false;
      if (stageFilter !== "all" && t.stage !== stageFilter) return false;
      return true;
    });
  }, [templates, scopeFilter, stageFilter]);

  const selected = useMemo(
    () => filtered.find((t) => t.id === selectedId) || templates.find((t) => t.id === selectedId) || null,
    [filtered, templates, selectedId]
  );

  useEffect(() => {
    if (!selected) return;
    setEditName(selected.name);
    setEditDesc(selected.description);
    setEditContent(selected.content);
  }, [selected]);

  const isDirty = !!selected && (
    editName !== selected.name ||
    editDesc !== selected.description ||
    editContent !== selected.content
  );

  async function handleSave() {
    if (!selected) return;
    if (!editContent.trim()) {
      toast.error("Nội dung mẫu không được để trống");
      return;
    }
    setSaving(true);
    try {
      const updated = await api.updatePromptTemplate(selected.id, {
        name: editName,
        description: editDesc,
        content: editContent,
      });
      setTemplates((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      toast.success("Đã lưu thay đổi mẫu kịch bản AI");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    if (!selected || !selected.is_builtin) return;
    setResetting(true);
    try {
      const restored = await api.resetPromptTemplate(selected.id);
      setTemplates((prev) => prev.map((t) => (t.id === restored.id ? restored : t)));
      toast.success("Đã khôi phục về mặc định gốc");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setResetting(false);
    }
  }

  async function handleCreate() {
    if (!newName.trim() || !newContent.trim()) {
      toast.error("Nhập tên và nội dung cho mẫu mới");
      return;
    }
    setCreating(true);
    try {
      const created = await api.createPromptTemplate({
        scope: newScope,
        stage: newStage,
        name: newName,
        description: newDesc,
        content: newContent,
      });
      setTemplates((prev) => [...prev, created]);
      setSelectedId(created.id);
      setCreateOpen(false);
      setNewName("");
      setNewDesc("");
      setNewContent("");
      toast.success("Đã tạo mẫu kịch bản AI mới");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCreating(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    try {
      await api.deletePromptTemplate(deleteTarget.id);
      setTemplates((prev) => prev.filter((t) => t.id !== deleteTarget.id));
      if (selectedId === deleteTarget.id) {
        const rest = templates.filter((t) => t.id !== deleteTarget.id);
        setSelectedId(rest[0]?.id || "");
      }
      toast.success("Đã xóa mẫu tự tạo");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDeleteTarget(null);
    }
  }

  function handleCopyPlaceholder(ph: string) {
    const token = `{{${ph}}}`;
    navigator.clipboard?.writeText(token).catch(() => {});
    toast.success(`Đã copy ${token}`);
  }

  if (loading) {
    return (
      <div className="py-10 flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Đang tải kho kịch bản AI...
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center rounded-md border bg-muted p-0.5 text-xs">
          {[
            { id: "all", label: "Tất cả nhánh" },
            { id: "threads", label: "Threads" },
            { id: "affiliate", label: "Affiliate" },
          ].map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setScopeFilter(s.id)}
              className={cn(
                "rounded px-2.5 py-1 font-medium cursor-pointer transition-colors",
                scopeFilter === s.id ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {s.label}
            </button>
          ))}
        </div>

        <NativeSelect
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value)}
          className="h-8 w-44 text-xs"
        >
          <option value="all">Mọi giai đoạn</option>
          <option value="pass1">Pass 1 · Viết nháp</option>
          <option value="pass2">Pass 2 · Giám khảo</option>
          <option value="style">Phong cách kể chuyện</option>
        </NativeSelect>

        <Button
          size="sm"
          variant="outline"
          className="ml-auto"
          onClick={() => {
            if (scopeFilter === "affiliate" || scopeFilter === "threads") {
              setNewScope(scopeFilter);
            }
            if (selected) {
              setNewContent(selected.content);
            }
            setCreateOpen(true);
          }}
        >
          <Plus className="h-3.5 w-3.5" /> Tạo mẫu mới
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        <Card className="lg:col-span-4">
          <div className="divide-y max-h-[620px] overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="p-4 text-xs text-muted-foreground text-center">
                Không có mẫu nào khớp bộ lọc.
              </div>
            ) : (
              filtered.map((tpl) => {
                const active = selected?.id === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setSelectedId(tpl.id)}
                    className={cn(
                      "w-full text-left p-3 space-y-1 transition-colors cursor-pointer",
                      active ? "bg-primary/5 border-l-2 border-l-primary" : "hover:bg-accent/50"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold leading-snug">{tpl.name}</span>
                      {!tpl.is_builtin ? (
                        <Badge variant="outline" className="text-[10px] shrink-0">Tự tạo</Badge>
                      ) : tpl.is_customized ? (
                        <Badge variant="secondary" className="text-[10px] shrink-0 text-amber-700 dark:text-amber-300">Đã sửa</Badge>
                      ) : (
                        <Badge variant="secondary" className="text-[10px] shrink-0">Mặc định</Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                      <span className="uppercase font-medium">{tpl.scope}</span>
                      <span>·</span>
                      <span>{STAGE_LABELS[tpl.stage]}</span>
                    </div>
                    {tpl.description && (
                      <p className="text-[11px] text-muted-foreground line-clamp-2">{tpl.description}</p>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </Card>

        <Card className="lg:col-span-8">
          <CardContent className="p-4 space-y-3">
            {!selected ? (
              <div className="py-12 text-center text-xs text-muted-foreground">
                Chọn một mẫu kịch bản bên trái để xem và chỉnh sửa.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <Badge variant="outline" className="uppercase">{selected.scope}</Badge>
                    <Badge variant="secondary">{STAGE_LABELS[selected.stage]}</Badge>
                    <span className="text-[11px] font-mono text-muted-foreground">{selected.id}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {selected.is_builtin && selected.is_customized && (
                      <Button size="sm" variant="outline" onClick={handleReset} disabled={resetting}>
                        {resetting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                        Khôi phục mặc định
                      </Button>
                    )}
                    {!selected.is_builtin && (
                      <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setDeleteTarget(selected)}>
                        <Trash2 className="h-3.5 w-3.5" /> Xóa
                      </Button>
                    )}
                    <Button size="sm" onClick={handleSave} disabled={saving || !isDirty}>
                      {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                      Lưu thay đổi
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                  <div className="space-y-1">
                    <label className="font-medium">Tên hiển thị</label>
                    <Input value={editName} onChange={(e) => setEditName(e.target.value)} className="h-8 text-xs" />
                  </div>
                  <div className="space-y-1">
                    <label className="font-medium">Mô tả</label>
                    <Input value={editDesc} onChange={(e) => setEditDesc(e.target.value)} className="h-8 text-xs" />
                  </div>
                </div>

                {selected.placeholders.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[11px] text-muted-foreground">
                      Biến động hỗ trợ (bấm để copy giữ nguyên vị trí khi sửa):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {selected.placeholders.map((ph) => (
                        <button
                          key={ph}
                          type="button"
                          onClick={() => handleCopyPlaceholder(ph)}
                          className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[10px] hover:bg-accent cursor-pointer transition-colors"
                          title={`Copy {{${ph}}}`}
                        >
                          {`{{${ph}}}`}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-xs font-medium">Nội dung prompt / khung kịch bản AI</label>
                  <Textarea
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    rows={18}
                    className="font-mono text-xs leading-relaxed"
                  />
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-base">Tạo mẫu kịch bản AI mới</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="font-medium">Nhánh</label>
                <NativeSelect value={newScope} onChange={(e) => setNewScope(e.target.value)} className="h-8 text-xs">
                  <option value="threads">Threads</option>
                  <option value="affiliate">Affiliate</option>
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <label className="font-medium">Giai đoạn</label>
                <NativeSelect value={newStage} onChange={(e) => setNewStage(e.target.value as TemplateStage)} className="h-8 text-xs">
                  <option value="pass1">Pass 1 · Viết nháp</option>
                  <option value="pass2">Pass 2 · Giám khảo</option>
                  <option value="style">Phong cách</option>
                </NativeSelect>
              </div>
            </div>
            <div className="space-y-1">
              <label className="font-medium">Tên mẫu</label>
              <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="vd: Threads — Kể chuyện đêm khuya" className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <label className="font-medium">Mô tả</label>
              <Input value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="Tóm tắt mục đích mẫu..." className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <label className="font-medium">Nội dung prompt</label>
              <Textarea value={newContent} onChange={(e) => setNewContent(e.target.value)} rows={10} className="font-mono text-xs leading-relaxed" />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)}>Hủy</Button>
              <Button size="sm" onClick={handleCreate} disabled={creating}>
                {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Tạo mẫu
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Xóa mẫu kịch bản tự tạo?"
        description={deleteTarget?.name}
        confirmLabel="Xóa"
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
