import { useMemo, useState } from "react";
import { Check, ChevronsUpDown, Volume2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface PickerOption {
  value: string;
  label: string;
  sublabel?: string;
}

interface AssetComboboxProps {
  value: string | null;
  onChange: (value: string | null) => void;
  options: PickerOption[];
  placeholder: string;
  onPreview?: (value: string) => void;
  className?: string;
}

export function AssetCombobox({
  value,
  onChange,
  options,
  placeholder,
  onPreview,
  className,
}: AssetComboboxProps) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");

  const selected = useMemo(() => options.find((o) => o.value === value) || null, [options, value]);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return options.slice(0, 60);
    return options
      .filter((o) => o.label.toLowerCase().includes(query) || (o.sublabel || "").toLowerCase().includes(query))
      .slice(0, 60);
  }, [options, q]);

  return (
    <div className={cn("flex items-center gap-1", className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full justify-between font-normal text-xs h-8 px-2.5"
          >
            <span className="truncate">{selected ? selected.label : placeholder}</span>
            <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-80 p-2">
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Tìm theo tên hoặc ngữ cảnh..."
            className="h-8 text-xs mb-2"
            autoFocus
          />
          <div className="max-h-60 overflow-y-auto space-y-0.5">
            {value && (
              <button
                type="button"
                onClick={() => {
                  onChange(null);
                  setOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-accent cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                <span>Không chọn</span>
              </button>
            )}
            {filtered.map((opt) => (
              <div
                key={opt.value}
                className={cn(
                  "flex items-center gap-1 rounded px-2 py-1.5 text-xs hover:bg-accent cursor-pointer",
                  opt.value === value && "bg-accent font-medium"
                )}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <Check className={cn("h-3.5 w-3.5 shrink-0", opt.value === value ? "opacity-100" : "opacity-0")} />
                <div className="min-w-0 flex-1">
                  <div className="truncate">{opt.label}</div>
                  {opt.sublabel && <div className="truncate text-[11px] text-muted-foreground">{opt.sublabel}</div>}
                </div>
                {onPreview && (
                  <button
                    type="button"
                    className="rounded p-1 hover:bg-background text-muted-foreground hover:text-foreground cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      onPreview(opt.value);
                    }}
                    title="Nghe / xem thử"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
            {filtered.length === 0 && (
              <div className="py-4 text-center text-xs text-muted-foreground">Không có kết quả</div>
            )}
          </div>
        </PopoverContent>
      </Popover>
      {value && onPreview && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 shrink-0"
          onClick={() => onPreview(value)}
          title="Nghe thử"
        >
          <Volume2 className="h-3.5 w-3.5" />
        </Button>
      )}
    </div>
  );
}
