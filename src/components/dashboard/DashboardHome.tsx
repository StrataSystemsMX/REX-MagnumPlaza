import { ArrowRight, CalendarDays, CheckCircle2, Landmark } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { EventRow, KIND_DOT } from "@/components/calendar/calendar-ui";
import { KPI_CONFIG, KpiGrid, type KpiKey } from "@/components/reports/KpiGrid";
import { ToneBadge, type Tone } from "@/components/shared/ToneBadge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import type { KpiSet } from "@/server/services/kpi-queries";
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

// Piezas del dashboard (rediseño 2026-12-30): grupo "Principales" (4 KPIs),
// grupo "Operación" (los otros 6), y próximos vencimientos junto a prediales.
// Las tarjetas de KPI, etiquetas, tarjetas y barras son las compartidas
// (KpiGrid, ToneBadge, ui/card, ui/progress): aquí solo se acomodan.

const HERO_KPIS: ReadonlyArray<KpiKey> = ["occupancyRate", "mrr", "collectionRate", "overdueRate"];
const OPERATION_KPIS: ReadonlyArray<KpiKey> = KPI_CONFIG.map((c) => c.key).filter(
  (k) => !HERO_KPIS.includes(k),
);

// ─── Contenedores ────────────────────────────────────────────────────────────

/** Grupo con subtítulo ("Principales", "Operación"). */
function DashSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-base font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

/** Card de shadcn con título, subtítulo y acción, como la usan los paneles del dashboard. */
function DashCard({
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
    <Card className={cn("gap-3", className)}>
      <CardHeader className="px-5">
        <CardTitle className="text-sm font-semibold">{title}</CardTitle>
        {subtitle ? <CardDescription className="text-xs">{subtitle}</CardDescription> : null}
        {action ? <CardAction>{action}</CardAction> : null}
      </CardHeader>
      <CardContent className="flex-1 px-5 pb-1">{children}</CardContent>
    </Card>
  );
}

// ─── KPIs ────────────────────────────────────────────────────────────────────

export function HeroKpis({ kpiSet }: { kpiSet: KpiSet }) {
  return (
    <DashSection title="Principales">
      <KpiGrid kpiSet={kpiSet} keys={HERO_KPIS} columns={4} compact={false} />
    </DashSection>
  );
}

export function OperationsKpis({ kpiSet }: { kpiSet: KpiSet }) {
  return (
    <DashSection title="Operación">
      <KpiGrid kpiSet={kpiSet} keys={OPERATION_KPIS} columns={3} />
    </DashSection>
  );
}

// ─── Prediales ───────────────────────────────────────────────────────────────

const MISSING_LABEL: Record<PredialMissing["status"], { label: string; tone: Tone }> = {
  overdue: { label: "Vencido", tone: "danger" },
  pending: { label: "Pendiente", tone: "neutral" },
  unregistered: { label: "Sin registrar", tone: "warning" },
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
            <Progress
              value={pct}
              aria-label="Prediales pagados"
              className="mt-2 [&_[data-slot=progress-track]]:h-2"
            />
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
                {summary.missing.map((m) => (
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
                        <ToneBadge tone={MISSING_LABEL[m.status].tone}>{MISSING_LABEL[m.status].label}</ToneBadge>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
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
      action={
        <Link href="/calendario" className={buttonVariants({ variant: "link", size: "xs" })}>
          Ver calendario
          <ArrowRight data-icon="inline-end" />
        </Link>
      }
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
