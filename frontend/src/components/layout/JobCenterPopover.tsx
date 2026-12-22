import { useState } from "react";
import { ChevronDown, ChevronRight, Loader2, RotateCcw, Square, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "@/lib/api";
import type { JobInfo } from "@/types";

interface JobCenterPopoverProps {
  jobs: JobInfo[];
  onRefreshJobs: () => void;
}

export function JobCenterPopover({ jobs, onRefreshJobs }: JobCenterPopoverProps) {
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const running = jobs.filter((j) => j.status === "running" || j.status === "queued");
  const currentJob = running[0];
  const hasFinished = jobs.some(
    (j) => j.status === "done" || j.status === "failed" || j.status === "error" || j.status === "cancelled"
  );

  async function handleRetry(id: number) {
    try {
      await api.retryJob(id);
      onRefreshJobs();
      toast.success("Đã đưa tác vụ vào hàng đợi chạy lại");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleCancel(id: number) {
    try {
      await api.cancelJob(id);
      onRefreshJobs();
      toast.info("Đã dừng tác vụ");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleClearFinished() {
    try {
      const res = await api.clearFinishedJobs();
      onRefreshJobs();
      if (res.removed > 0) toast.success(`Đã dọn ${res.removed} tác vụ đã xong`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs">
          {currentJob ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
              <span className="max-w-[120px] truncate">{currentJob.title}</span>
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
      <PopoverContent align="end" className="w-88 p-3">
        <div className="flex items-center justify-between mb-2">
          <div className="text-xs font-semibold">Tác vụ nền</div>
          {hasFinished && (
            <Button size="xs" variant="ghost" className="h-6 text-[11px]" onClick={handleClearFinished}>
              <Trash2 className="h-3 w-3" /> Dọn đã xong
            </Button>
          )}
        </div>
        {jobs.length === 0 ? (
          <div className="py-5 text-center text-xs text-muted-foreground">Chưa có tác vụ nào</div>
        ) : (
          <div className="max-h-80 overflow-y-auto space-y-2">
            {jobs.slice(0, 15).map((j) => {
              const isOpen = expandedId === j.id;
              const pct = Math.round(j.progress * 100);
              return (
                <div key={j.id} className="rounded-md border p-2 text-xs space-y-1.5">
                  <button
                    type="button"
                    className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                    onClick={() => setExpandedId(isOpen ? null : j.id)}
                  >
                    <span className="flex items-center gap-1 min-w-0 font-medium">
                      {isOpen ? (
                        <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
                      ) : (
                        <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" />
                      )}
                      <span className="truncate">{j.title}</span>
                    </span>
                    <Badge
                      variant={
                        j.status === "done"
                          ? "success"
                          : j.status === "failed" || j.status === "error"
                            ? "destructive"
                            : j.status === "running"
                              ? "warning"
                              : "secondary"
                      }
                    >
                      {j.status === "running" ? `${pct}%` : j.status}
                    </Badge>
                  </button>

                  {j.status === "running" && (
                    <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                      <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                    </div>
                  )}

                  <div className="text-[11px] text-muted-foreground truncate">{j.error || j.message}</div>

                  {isOpen && (
                    <div className="rounded bg-muted/60 p-2 space-y-1 text-[10px] font-mono max-h-36 overflow-y-auto">
                      {(j.detail || []).map((line, i) => (
                        <div key={`d-${i}`} className="text-muted-foreground break-words">
                          {line}
                        </div>
                      ))}
                      {(j.log || []).slice(-10).map((entry, i) => (
                        <div key={`l-${i}`} className="break-words">
                          {Array.isArray(entry) ? entry[1] : String(entry)}
                        </div>
                      ))}
                      {j.error && <div className="text-destructive break-words">{j.error}</div>}
                    </div>
                  )}

                  {(j.status === "running" || j.status === "queued") && (
                    <Button
                      variant="ghost"
                      size="xs"
                      className="h-6 text-destructive px-1.5"
                      onClick={() => handleCancel(j.id)}
                    >
                      <Square className="h-3 w-3 mr-1" /> Dừng
                    </Button>
                  )}

                  {(j.status === "failed" || j.status === "error" || j.status === "cancelled") && j.can_retry && (
                    <Button
                      variant="outline"
                      size="xs"
                      className="h-6 px-2 text-[11px]"
                      onClick={() => handleRetry(j.id)}
                    >
                      <RotateCcw className="h-3 w-3 mr-1" /> Thử lại
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
