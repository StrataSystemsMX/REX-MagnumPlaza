import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Landmark,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { EventRow, KIND_DOT } from "@/components/calendar/calendar-ui";
import {
  CollectionsByMonthChart,
  type CollectionsMonth,
} from "@/components/dashboard/CollectionsByMonthChart";
import { KPI_CONFIG } from "@/components/reports/KpiGrid";
import type { KpiSet, KpiStatus, KpiValue } from "@/server/services/kpi-queries";
import {
  CALENDAR_EVENT_KINDS,
  formatDayHeading,
  groupEventsByDay,
  monthParam,
  type CalendarEvent,
  type CalendarEventKind,
  type PredialMissing,
  type PredialSummary,
} from "@/shared/calendar";
import { formatMXN } from "@/shared/format-currency";
import { formatDate } from "@/shared/format-date";
import { cn } from "@/shared/utils";

// Piezas del dashboard (rediseño 2026-12-30): KPIs principales arriba, cobranza
// por mes y prediales, próximos vencimientos y el resto de los KPIs.

type KpiKey = keyof KpiSet;

const HERO_KPIS: ReadonlyArray<KpiKey> = ["occupancyRate", "mrr", "collectionRate", "overdueRate"];
const PERCENT_KPIS: ReadonlySet<KpiKey> = new Set(["occupancyRate", "collectionRate", "overdueRate"]);

const STATUS_UI: Record<
  Exclude<KpiStatus, "neutral">,
  { label: string; icon: LucideIcon; pill: string; chip: string; bar: string }
> = {
  good: {
    label: "En meta",
    icon: CheckCircle2,
    pill: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
    chip: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
    bar: "bg-emerald-500",
  },
  warning: {
    label: "Atención",
    icon: AlertTriangle,
    pill: "bg-amber-500/15 text-amber-800 dark:text-amber-400",
    chip: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
    bar: "bg-amber-500",
  },
  bad: {
    label: "Crítico",
    icon: AlertOctagon,
    pill: "bg-red-500/10 text-red-700 dark:text-red-400",
    chip: "bg-red-500/10 text-red-600 dark:text-red-400",
    bar: "bg-red-500",
  },
};

function kpiConfig(key: KpiKey) {
  const cfg = KPI_CONFIG.find((c) => c.key === key);
  if (!cfg) throw new Error(`KPI sin configuración: ${key}`);
  return cfg;
}

// ─── Contenedor ──────────────────────────────────────────────────────────────

export function DashCard({
  title,
  subtitle,
  action,
  className,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("flex flex-col rounded-xl border bg-card shadow-sm", className)}>
      <header className="flex items-start justify-between gap-3 px-5 pt-4">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">{title}</h2>
          {subtitle ? <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p> : null}
        </div>
        {action}
      </header>
      <div className="flex-1 px-5 pb-5 pt-3">{children}</div>
    </section>
  );
}

function CardLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline"
    >
      {children}
      <ArrowRight className="size-3.5" />
    </Link>
  );
}

function StatusPill({ status }: { status: KpiStatus }) {
  if (status === "neutral") return null;
  const ui = STATUS_UI[status];
  const Icon = ui.icon;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium", ui.pill)}>
      <Icon className="size-3" />
      {ui.label}
    </span>
  );
}

// ─── KPIs principales ────────────────────────────────────────────────────────

export function HeroKpis({ kpiSet }: { kpiSet: KpiSet }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {HERO_KPIS.map((key) => (
        <HeroKpi key={key} kpiKey={key} kpi={kpiSet[key]} />
      ))}
    </div>
  );
}

function HeroKpi({ kpiKey, kpi }: { kpiKey: KpiKey; kpi: KpiValue | null }) {
  const cfg = kpiConfig(kpiKey);
  const Icon = cfg.icon;
  const ui = kpi && kpi.status !== "neutral" ? STATUS_UI[kpi.status] : null;
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-5 shadow-sm" title={cfg.description}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-lg",
              ui?.chip ?? "bg-primary/10 text-primary",
            )}
          >
            <Icon className="size-4" />
          </span>
          <span className="truncate text-sm font-medium text-muted-foreground">{cfg.label}</span>
        </div>
      </div>
      <div className="flex items-end justify-between gap-2">
        <p className={cn("text-3xl font-semibold tracking-tight tabular-nums", !kpi && "text-muted-foreground")}>
          {kpi?.formatted ?? "—"}
        </p>
        {kpi ? (
          <span className="pb-1">
            <StatusPill status={kpi.status} />
          </span>
        ) : null}
      </div>
      {PERCENT_KPIS.has(kpiKey) ? (
        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
          {kpi ? (
            <div
              className={cn("h-full rounded-full", ui?.bar ?? "bg-primary")}
              style={{ width: `${Math.min(Math.max(kpi.raw, 0), 100)}%` }}
            />
          ) : null}
        </div>
      ) : null}
      <p className="line-clamp-2 text-xs text-muted-foreground">{kpi?.detail ?? "Sin datos suficientes"}</p>
    </div>
  );
}

// ─── Resto de KPIs ───────────────────────────────────────────────────────────

export function OperationsKpis({ kpiSet, className }: { kpiSet: KpiSet; className?: string }) {
  const keys = KPI_CONFIG.map((c) => c.key).filter((k) => !HERO_KPIS.includes(k));
  return (
    <DashCard
      title="Operación"
      subtitle="Rentabilidad, contratos y mantenimiento del periodo"
      action={<CardLink href="/reportes">Reportes</CardLink>}
      className={className}
    >
      <ul className="-mx-2 divide-y">
        {keys.map((key) => {
          const cfg = kpiConfig(key);
          const kpi = kpiSet[key];
          const Icon = cfg.icon;
          return (
            <li key={key} className="flex items-center gap-3 px-2 py-2.5" title={cfg.description}>
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <Icon className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{cfg.label}</p>
                <p className="truncate text-xs text-muted-foreground">{kpi?.detail ?? "Sin datos suficientes"}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <span className={cn("text-sm font-semibold tabular-nums", !kpi && "text-muted-foreground")}>
                  {kpi?.formatted ?? "—"}
                </span>
                {kpi ? <StatusPill status={kpi.status} /> : null}
              </div>
            </li>
          );
        })}
      </ul>
    </DashCard>
  );
}

// ─── Cobranza por mes ────────────────────────────────────────────────────────

export function CollectionsCard({
  year,
  months,
  currentMonth,
  highlightMonth,
  className,
}: {
  year: number;
  months: ReadonlyArray<CollectionsMonth>;
  /** Último mes que ya transcurrió (para el "a la fecha"). */
  currentMonth: number;
  highlightMonth?: number;
  className?: string;
}) {
  const toDate = months.filter((m) => m.month <= currentMonth);
  const expected = toDate.reduce((acc, m) => acc + m.expected, 0);
  const collected = toDate.reduce((acc, m) => acc + m.collected, 0);
  const pct = expected > 0 ? Math.round((collected / expected) * 100) : null;
  return (
    <DashCard
      title={`Cobranza por mes · ${year}`}
      subtitle={
        expected > 0
          ? `Cobrado a la fecha ${formatMXN(collected)} de ${formatMXN(expected)}${pct !== null ? ` (${pct}%)` : ""}`
          : "Sin rentas registradas este año"
      }
      action={<CardLink href="/collections">Cobranza</CardLink>}
      className={className}
    >
      <CollectionsByMonthChart year={year} months={months} highlightMonth={highlightMonth} />
    </DashCard>
  );
}

// ─── Prediales ───────────────────────────────────────────────────────────────

const MISSING_SHOWN = 5;

const MISSING_LABEL: Record<PredialMissing["status"], { label: string; className: string }> = {
  overdue: { label: "Vencido", className: "bg-red-500/10 text-red-700 dark:text-red-400" },
  pending: { label: "Pendiente", className: "bg-muted text-foreground" },
  unregistered: { label: "Sin registrar", className: "bg-amber-500/15 text-amber-800 dark:text-amber-400" },
};

export function PredialCard({
  year,
  summary,
  className,
}: {
  year: number;
  summary: PredialSummary;
  className?: string;
}) {
  const pct = summary.total > 0 ? Math.round((summary.paid / summary.total) * 100) : 0;
  return (
    <DashCard
      title={`Prediales ${year}`}
      subtitle="Inmuebles con clave catastral o predial registrado"
      action={<CardLink href="/calendario">Calendario</CardLink>}
      className={className}
    >
      {summary.total === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground">
          <Landmark className="size-7" />
          Ningún inmueble tiene clave catastral todavía.
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <div className="flex items-end justify-between gap-2">
              <p>
                <span className="text-3xl font-semibold tabular-nums">{summary.paid}</span>
                <span className="text-sm text-muted-foreground"> de {summary.total} pagados</span>
              </p>
              <span className="text-xs tabular-nums text-muted-foreground">{pct}%</span>
            </div>
            <div
              className="mt-2 h-2 overflow-hidden rounded-full bg-muted"
              role="meter"
              aria-valuemin={0}
              aria-valuemax={summary.total}
              aria-valuenow={summary.paid}
              aria-label="Prediales pagados"
            >
              <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg bg-muted/50 px-3 py-2">
              <p className="text-xs text-muted-foreground">Pagado</p>
              <p className="text-sm font-semibold tabular-nums">{formatMXN(summary.paidAmount)}</p>
            </div>
            <div className="rounded-lg bg-muted/50 px-3 py-2">
              <p className="text-xs text-muted-foreground">Por pagar</p>
              <p className="text-sm font-semibold tabular-nums">{formatMXN(summary.pendingAmount)}</p>
            </div>
          </div>

          {summary.missing.length > 0 ? (
            <div>
              <p className="pb-1 text-xs font-medium text-muted-foreground">
                Faltan {summary.missing.length}
                {summary.overdue > 0 ? ` · ${summary.overdue} vencido${summary.overdue === 1 ? "" : "s"}` : ""}
              </p>
              <ul className="-mx-2">
                {summary.missing.slice(0, MISSING_SHOWN).map((m) => (
                  <li key={m.propertyId}>
                    <Link
                      href={`/plazas/${m.propertyId}?tab=predial`}
                      className="group flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-muted/60"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium group-hover:underline">{m.propertyName}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {m.dueDate ? `Vence ${formatDate(m.dueDate)}` : "Sin predial capturado"}
                          {m.payerLabel ? ` · ${m.payerLabel}` : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-0.5">
                        {m.amount !== null ? (
                          <span className="text-sm tabular-nums">{formatMXN(m.amount)}</span>
                        ) : null}
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[11px] font-medium",
                            MISSING_LABEL[m.status].className,
                          )}
                        >
                          {MISSING_LABEL[m.status].label}
                        </span>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
              {summary.missing.length > MISSING_SHOWN ? (
                <Link href="/calendario" className="mt-1 inline-block text-xs text-muted-foreground hover:underline">
                  y {summary.missing.length - MISSING_SHOWN} más en el calendario
                </Link>
              ) : null}
            </div>
          ) : (
            <p className="flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="size-4" />
              Todos los prediales del año están pagados.
            </p>
          )}
        </div>
      )}
    </DashCard>
  );
}

// ─── Próximos vencimientos ───────────────────────────────────────────────────

const UPCOMING_DAYS_SHOWN = 6;
/** Más de esta cantidad de fechas del mismo tipo en un día se agrupan en un renglón. */
const AGGREGATE_FROM = 2;

const GROUP_TITLE: Record<CalendarEventKind, string> = {
  RENT: "rentas vencen",
  PREDIAL: "prediales vencen",
  CONTRACT_END: "contratos terminan",
  INSURANCE: "seguros vencen",
};

export function UpcomingCard({
  events,
  days,
  className,
}: {
  events: ReadonlyArray<CalendarEvent>;
  days: number;
  className?: string;
}) {
  const byDay = [...groupEventsByDay(events).entries()].slice(0, UPCOMING_DAYS_SHOWN);
  return (
    <DashCard
      title={`Próximos ${days} días`}
      subtitle="Rentas por cobrar, prediales, fin de contratos y seguros"
      action={<CardLink href="/calendario">Ver calendario</CardLink>}
      className={className}
    >
      {byDay.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground">
          <CalendarDays className="size-7" />
          Sin fechas en los próximos {days} días.
        </div>
      ) : (
        <div className="space-y-3">
          {byDay.map(([date, list]) => (
            <div key={date}>
              <p className="pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {formatDayHeading(date)}
              </p>
              <div className="-mx-2">
                {CALENDAR_EVENT_KINDS.map((kind) => {
                  const ofKind = list.filter((e) => e.kind === kind);
                  if (ofKind.length > AGGREGATE_FROM) {
                    return <DayGroupRow key={kind} date={date} kind={kind} events={ofKind} />;
                  }
                  return ofKind.map((e) => <EventRow key={e.id} event={e} showKind />);
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </DashCard>
  );
}

/** Varias fechas del mismo tipo en un día, en un solo renglón ("29 rentas vencen"). */
function DayGroupRow({
  date,
  kind,
  events,
}: {
  date: string;
  kind: CalendarEventKind;
  events: CalendarEvent[];
}) {
  const unpaid = events.filter((e) => e.status === "pending" || e.status === "overdue");
  const total = (kind === "CONTRACT_END" ? events : unpaid).reduce((acc, e) => acc + (e.amount ?? 0), 0);
  const [y, m] = date.split("-").map(Number);
  const href = y && m ? `/calendario?mes=${monthParam({ year: y, month: m - 1 })}` : "/calendario";
  const detail =
    kind === "CONTRACT_END"
      ? `Renta mensual en conjunto ${formatMXN(total)}`
      : kind === "INSURANCE"
        ? "Revisa las pólizas en el calendario"
        : unpaid.length === 0
          ? "Todos pagados"
          : `${events.length - unpaid.length} pagados · ${unpaid.length} pendientes`;
  return (
    <Link href={href} className="group flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted/60">
      <span className={cn("size-2 shrink-0 rounded-full", KIND_DOT[kind])} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium group-hover:underline">
          {events.length} {GROUP_TITLE[kind]}
        </p>
        <p className="truncate text-xs text-muted-foreground">{detail}</p>
      </div>
      {(kind === "RENT" || kind === "PREDIAL") && total > 0 ? (
        <div className="flex shrink-0 flex-col items-end">
          <span className="text-sm tabular-nums">{formatMXN(total)}</span>
          <span className="text-[11px] text-muted-foreground">{kind === "RENT" ? "por cobrar" : "por pagar"}</span>
        </div>
      ) : null}
    </Link>
  );
}
