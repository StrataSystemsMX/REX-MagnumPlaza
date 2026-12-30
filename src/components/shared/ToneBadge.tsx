import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/shared/utils";

/**
 * Etiqueta de estado compartida (semáforo de KPIs, estado de fechas del
 * calendario, prediales faltantes). Cada módulo traduce su estado a un tono;
 * los colores viven solo aquí.
 */
export type Tone = "success" | "warning" | "danger" | "neutral" | "muted";

const TONE_CLASSES: Record<Tone, string> = {
  success: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  warning: "bg-amber-500/15 text-amber-800 dark:text-amber-400",
  danger: "bg-red-500/10 text-red-700 dark:text-red-400",
  neutral: "bg-muted text-foreground",
  muted: "bg-muted font-normal text-muted-foreground",
};

export function ToneBadge({
  tone,
  icon: Icon,
  className,
  children,
}: {
  tone: Tone;
  icon?: LucideIcon;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Badge variant="secondary" className={cn("text-[11px]", TONE_CLASSES[tone], className)}>
      {Icon ? <Icon /> : null}
      {children}
    </Badge>
  );
}
