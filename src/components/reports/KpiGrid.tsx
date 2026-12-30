import {
  AlertOctagon,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  DollarSign,
  Home,
  RefreshCw,
  Timer,
  TrendingUp,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { ToneBadge, type Tone } from "@/components/shared/ToneBadge";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import type { KpiSet, KpiStatus, KpiValue } from "@/server/services/kpi-queries";
import { cn } from "@/shared/utils";

export type KpiKey = keyof KpiSet;

export const KPI_CONFIG: {
  key: KpiKey;
  label: string;
  icon: typeof Home;
  description: string;
}[] = [
  {
    key: "occupancyRate",
    label: "Ocupación",
    icon: Home,
    description: "% de locales con contrato vigente al corte del periodo",
  },
  {
    key: "mrr",
    label: "Ingreso mensual",
    icon: DollarSign,
    description: "Rentas cobradas en el periodo (promedio mensual en vista anual); el detalle muestra lo contratado",
  },
  {
    key: "collectionRate",
    label: "Cobranza puntual",
    icon: CheckCircle2,
    description: "Rentas pagadas a tiempo ÷ rentas vencidas del periodo; el detalle muestra el % del monto cobrado",
  },
  {
    key: "overdueRate",
    label: "Cartera vencida",
    icon: AlertTriangle,
    description:
      "Dinero de rentas que ya vencieron y no se ha cobrado. El % es cuánto falta por cobrar de todo lo que ya debió pagarse en el periodo (sin intereses). Entre más bajo, mejor: la meta es 5% o menos",
  },
  {
    key: "roi",
    label: "Rentabilidad por local",
    icon: BarChart3,
    description:
      "Ingreso neto promedio por local al mes: cobrado − su mantenimiento − su parte de los gastos comunes (egresos, predial y mantenimiento de áreas comunes, repartidos por m²). El color sigue el margen",
  },
  {
    key: "avgVacancyDays",
    label: "Vacancia promedio",
    icon: Clock,
    description: "Días promedio sin inquilino entre un contrato y el siguiente de otro inquilino",
  },
  {
    key: "tenantTurnover",
    label: "Rotación",
    icon: RefreshCw,
    description:
      "% de inquilinos que dejaron el local en el periodo (una renovación no cuenta); el detalle muestra cuántos entraron y salieron",
  },
  {
    key: "renewalRate",
    label: "Renovaciones",
    icon: TrendingUp,
    description: "% de contratos que, al llegar a su fin, el mismo inquilino renovó",
  },
  {
    key: "maintenanceCostPerSqm",
    label: "Mantenimiento / m²",
    icon: Wrench,
    description: "Costo de mantenimiento completado a cargo del dueño, por m² rentable",
  },
  {
    key: "avgResolutionDays",
    label: "Resolución mantenimiento",
    icon: Timer,
    description: "Días promedio para completar solicitudes de mantenimiento",
  },
];

// ─── Tarjeta única de KPI ────────────────────────────────────────────────────
// La usan el dashboard (grupos Principales y Operación), /reportes y la ficha
// del inmueble. El semáforo se traduce a un tono de ToneBadge.

const STATUS_UI: Record<
  Exclude<KpiStatus, "neutral">,
  { label: string; icon: LucideIcon; tone: Tone; chip: string; bar: string }
> = {
  good: {
    label: "En meta",
    icon: CheckCircle2,
    tone: "success",
    chip: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
    bar: "[&_[data-slot=progress-indicator]]:bg-emerald-500",
  },
  warning: {
    label: "Atención",
    icon: AlertTriangle,
    tone: "warning",
    chip: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
    bar: "[&_[data-slot=progress-indicator]]:bg-amber-500",
  },
  bad: {
    label: "Crítico",
    icon: AlertOctagon,
    tone: "danger",
    chip: "bg-red-500/10 text-red-600 dark:text-red-400",
    bar: "[&_[data-slot=progress-indicator]]:bg-red-500",
  },
};

/** KPIs en porcentaje: la tarjeta grande les agrega barra de avance. */
const PERCENT_KPIS: ReadonlySet<KpiKey> = new Set(["occupancyRate", "collectionRate", "overdueRate"]);

function kpiConfig(key: KpiKey) {
  const cfg = KPI_CONFIG.find((c) => c.key === key);
  if (!cfg) throw new Error(`KPI sin configuración: ${key}`);
  return cfg;
}

function KpiStatusBadge({ status }: { status: KpiStatus }) {
  if (status === "neutral") return null;
  const ui = STATUS_UI[status];
  return (
    <ToneBadge tone={ui.tone} icon={ui.icon}>
      {ui.label}
    </ToneBadge>
  );
}

/** `compact`: número más chico y sin barra (grupo Operación, reportes, ficha). */
export function KpiCard({
  kpiKey,
  kpi,
  compact = false,
}: {
  kpiKey: KpiKey;
  kpi: KpiValue | null;
  compact?: boolean;
}) {
  const cfg = kpiConfig(kpiKey);
  const Icon = cfg.icon;
  const ui = kpi && kpi.status !== "neutral" ? STATUS_UI[kpi.status] : null;
  return (
    <Card className={compact ? "gap-2 p-4" : "gap-3 p-5"} title={cfg.description}>
      <div className={cn("flex min-w-0 items-center", compact ? "gap-2" : "gap-2.5")}>
        <span
          className={cn(
            "flex shrink-0 items-center justify-center rounded-lg",
            compact ? "size-8" : "size-9",
            ui?.chip ?? "bg-primary/10 text-primary",
          )}
        >
          <Icon className="size-4" />
        </span>
        {/* Wraps instead of truncating: narrow grids (property page) still show the full name. */}
        <span className="line-clamp-2 text-sm leading-tight font-medium text-muted-foreground">{cfg.label}</span>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-x-2 gap-y-1">
        <p
          className={cn(
            "font-semibold tracking-tight tabular-nums",
            compact ? "text-2xl" : "text-3xl",
            !kpi && "text-muted-foreground",
          )}
        >
          {kpi?.formatted ?? "—"}
        </p>
        {kpi ? (
          <span className="pb-1">
            <KpiStatusBadge status={kpi.status} />
          </span>
        ) : null}
      </div>
      {!compact && PERCENT_KPIS.has(kpiKey) ? (
        <Progress
          value={kpi ? Math.min(Math.max(kpi.raw, 0), 100) : 0}
          aria-label={cfg.label}
          className={cn("[&_[data-slot=progress-track]]:h-1.5", ui?.bar)}
        />
      ) : null}
      <p className="line-clamp-2 text-xs text-muted-foreground">{kpi?.detail ?? "Sin datos suficientes"}</p>
    </Card>
  );
}

// Literal classes so Tailwind generates them.
const GRID_COLUMNS = {
  3: "grid gap-4 sm:grid-cols-2 xl:grid-cols-3",
  4: "grid gap-4 sm:grid-cols-2 xl:grid-cols-4",
  5: "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5",
} as const;

/** Rejilla de KPIs. Sin `keys` pinta los 10 en el orden de KPI_CONFIG. */
export function KpiGrid({
  kpiSet,
  keys = KPI_CONFIG.map((c) => c.key),
  columns = 5,
  compact = true,
}: {
  kpiSet: KpiSet;
  keys?: ReadonlyArray<KpiKey>;
  columns?: keyof typeof GRID_COLUMNS;
  compact?: boolean;
}) {
  return (
    <div className={GRID_COLUMNS[columns]}>
      {keys.map((key) => (
        <KpiCard key={key} kpiKey={key} kpi={kpiSet[key]} compact={compact} />
      ))}
    </div>
  );
}
