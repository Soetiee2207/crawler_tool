import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { AffiliateProduct } from "@/types";

interface ProductSidebarProps {
  products: AffiliateProduct[];
  selectedPid: string;
  onSelect: (pid: string) => void;
  onCreate: (body: { product_id: string; name: string; confirmed_price_today: string }) => Promise<void>;
  onDelete: (pid: string) => Promise<void>;
}

export function ProductSidebar({ products, selectedPid, onSelect, onCreate, onDelete }: ProductSidebarProps) {
  const [newPid, setNewPid] = useState("");
  const [newName, setNewName] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const [creating, setCreating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  async function handleAdd() {
    if (!newPid.trim() || !newName.trim()) return;
    setCreating(true);
    try {
      await onCreate({
        product_id: newPid.trim(),
        name: newName.trim(),
        confirmed_price_today: newPrice.trim(),
      });
      setNewPid("");
      setNewName("");
      setNewPrice("");
    } finally {
      setCreating(false);
    }
  }

  return (
    <Card className="lg:w-[272px] shrink-0 h-fit">
      <CardHeader className="py-3 px-3.5 pb-2">
        <CardTitle className="text-sm">Sản phẩm ({products.length})</CardTitle>
      </CardHeader>
      <CardContent className="p-3 pt-1 space-y-3 text-xs">
        <div className="space-y-1.5 rounded-md border p-2.5 bg-muted/30">
          <Input
            value={newPid}
            onChange={(e) => setNewPid(e.target.value)}
            placeholder="Mã SP (vd: sp_quat_01)"
            className="h-7 text-xs bg-card"
          />
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Tên sản phẩm"
            className="h-7 text-xs bg-card"
          />
          <Input
            value={newPrice}
            onChange={(e) => setNewPrice(e.target.value)}
            placeholder="Giá hôm nay (vd: 149k)"
            className="h-7 text-xs bg-card"
          />
          <Button size="xs" className="w-full" onClick={handleAdd} disabled={creating || !newPid.trim() || !newName.trim()}>
            <Plus className="h-3.5 w-3.5" /> Tạo sản phẩm
          </Button>
        </div>

        <div className="space-y-1 max-h-[480px] overflow-y-auto">
          {products.length === 0 ? (
            <div className="py-6 text-center text-muted-foreground">Chưa có sản phẩm nào</div>
          ) : (
            products.map((p) => {
              const active = p.product_id === selectedPid;
              return (
                <div
                  key={p.product_id}
                  onClick={() => onSelect(p.product_id)}
                  className={cn(
                    "group flex items-start justify-between gap-2 rounded-md border p-2 cursor-pointer transition-colors",
                    active ? "border-primary bg-primary/5" : "hover:bg-accent"
                  )}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="font-medium truncate">{p.name}</div>
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[10px] text-muted-foreground truncate">{p.product_id}</span>
                      <Badge variant={(p.vault_approved || 0) > 0 ? "success" : "outline"} className="px-1 py-0 text-[10px]">
                        B-roll {p.vault_approved || 0}
                      </Badge>
                    </div>
                  </div>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-6 w-6 opacity-60 group-hover:opacity-100 text-destructive shrink-0"
                    title="Xóa sản phẩm"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteTarget(p.product_id);
                    }}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              );
            })
          )}
        </div>
      </CardContent>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={`Xóa sản phẩm "${deleteTarget}"?`}
        description="Toàn bộ dữ liệu nguồn, kho B-roll và bản nháp của sản phẩm này sẽ bị xóa."
        confirmLabel="Xóa"
        onConfirm={async () => {
          if (deleteTarget) await onDelete(deleteTarget);
          setDeleteTarget(null);
        }}
      />
    </Card>
  );
}
