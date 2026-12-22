import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyState({ icon: Icon, title, description, action }: EmptyStateProps) {
  return (
    <Card>
      <CardContent className="py-12 px-6 flex flex-col items-center justify-center text-center gap-2.5">
        {Icon && (
          <div className="h-10 w-10 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
            <Icon className="h-5 w-5" />
          </div>
        )}
        <div className="text-sm font-medium">{title}</div>
        {description && <div className="text-xs text-muted-foreground max-w-md">{description}</div>}
        {action && <div className="pt-1">{action}</div>}
      </CardContent>
    </Card>
  );
}
