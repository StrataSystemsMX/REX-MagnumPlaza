"use client";

import { AlertTriangle, CalendarClock, ChevronLeft, ChevronRight, HandCoins, Landmark } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { EventRow, KIND_DOT } from "@/components/calendar/calendar-ui";
import { Button } from "@/components/ui/button";
import {
  CALENDAR_EVENT_KINDS,
  CALENDAR_KIND_LABEL,
  formatDayHeading,
  groupEventsByDay,
  WEEKDAY_SHORT,
  type CalendarDay,
  type CalendarEvent,
  type CalendarEventKind,
} from "@/shared/calendar";
import { formatMXN } from "@/shared/format-currency";
import { formatDate } from "@/shared/format-date";
import { cn } from "@/shared/utils";

interface Props {
  title: string;
  weeks: CalendarDay[][];
  events: CalendarEvent[];
  today: string;
  prevHref: string;
  nextHref: string;
  todayHref: string;
}

const MAX_CHIPS = 3;

export function CalendarView({ title, weeks, events, today, prevHref, nextHref, todayHref }: Props) {
  const monthDays = useMemo(() => weeks.flat().filter((d) => d.inMonth), [weeks]);
  const firstOfMonth = monthDays[0]?.date ?? today;
  const [selected, setSelected] = useState<string>(
    monthDays.some((d) => d.date === today) ? today : firstOfMonth,
  );
  const [hidden, setHidden] = useState<ReadonlySet<CalendarEventKind>>(new Set());

  const visible = useMemo(() => events.filter((e) => !hidden.has(e.kind)), [events, hidden]);
  const byDay = useMemo(() => groupEventsByDay(visible), [visible]);

  // Resumen del mes (sin los días de relleno de otros meses).
  const summary = useMemo(() => {
    const inMonth = events.filter((e) => monthDays.some((d) => d.date === e.date));
    const rents = inMonth.filter((e) => e.kind === "RENT");
    const unpaidRents = rents.filter((e) => e.status !== "paid");
    return {
      counts: Object.fromEntries(
        CALENDAR_EVENT_KINDS.map((k) => [k, inMonth.filter((e) => e.kind === k).length]),
      ) as Record<CalendarEventKind, number>,
      rents: rents.length,
      rentsPending: unpaidRents.reduce((acc, e) => acc + (e.amount ?? 0), 0),
      rentsOverdue: rents.filter((e) => e.status === "overdue").length,
      prediales: inMonth.filter((e) => e.kind === "PREDIAL" && e.status !== "paid").length,
      contractEnds: inMonth.filter((e) => e.kind === "CONTRACT_END").length,
    };
  }, [events, monthDays]);

  function toggleKind(kind: CalendarEventKind) {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  }

  const selectedEvents = byDay.get(selected) ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Calendario</h1>
          <p className="text-sm text-muted-foreground">
            Fechas de pago de renta y de predial, fin de contratos y vencimiento de seguros.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" aria-label="Mes anterior" render={<Link href={prevHref} />}>
            <ChevronLeft className="size-4" />
          </Button>
          <Button variant="outline" render={<Link href={todayHref} />}>
            Hoy
          </Button>
          <Button variant="outline" size="icon" aria-label="Mes siguiente" render={<Link href={nextHref} />}>
            <ChevronRight className="size-4" />
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SummaryTile
          icon={HandCoins}
          label="Rentas del mes"
          value={String(summary.rents)}
          sub={summary.rentsPending > 0 ? `${formatMXN(summary.rentsPending)} por cobrar` : "Todo cobrado"}
        />
        <SummaryTile
          icon={AlertTriangle}
          label="Rentas vencidas"
          value={String(summary.rentsOverdue)}
          sub="de este mes"
          tone={summary.rentsOverdue > 0 ? "danger" : "default"}
        />
        <SummaryTile
          icon={Landmark}
          label="Prediales por pagar"
          value={String(summary.prediales)}
          sub="vencen este mes"
          tone={summary.prediales > 0 ? "warning" : "default"}
        />
        <SummaryTile
          icon={CalendarClock}
          label="Contratos que terminan"
          value={String(summary.contractEnds)}
          sub="este mes"
          tone={summary.contractEnds > 0 ? "warning" : "default"}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        {/* @container: the grid adapts to the card's width, not the screen's. */}
        <section className="@container overflow-hidden rounded-xl border bg-card shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
            <h2 className="text-lg font-semibold">{title}</h2>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tipos de fecha">
              {CALENDAR_EVENT_KINDS.map((kind) => {
                const on = !hidden.has(kind);
                return (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleKind(kind)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors",
                      on ? "bg-background text-foreground" : "bg-muted/40 text-muted-foreground line-through",
                    )}
                  >
                    <span className={cn("size-2 rounded-full", KIND_DOT[kind], !on && "opacity-40")} />
                    {CALENDAR_KIND_LABEL[kind].many}
                    <span className="tabular-nums text-muted-foreground">{summary.counts[kind]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Cuadrícula del mes: siempre en forma de calendario */}
          <div>
            <div className="grid grid-cols-7 border-b bg-muted/30 text-xs font-medium text-muted-foreground">
              {WEEKDAY_SHORT.map((d) => (
                <div key={d} className="px-2 py-2 text-center">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {weeks.flat().map((day) => (
                <DayCell
                  key={day.date}
                  day={day}
                  events={byDay.get(day.date) ?? []}
                  isToday={day.date === today}
                  isSelected={day.date === selected}
                  onSelect={() => setSelected(day.date)}
                />
              ))}
            </div>
          </div>

        </section>

        <aside className="self-start rounded-xl border bg-card shadow-sm xl:sticky xl:top-4">
          <div className="border-b px-4 py-3">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {selected === today ? "Hoy" : "Día seleccionado"}
            </p>
            <h2 className="text-lg font-semibold">{formatDayHeading(selected)}</h2>
          </div>
          <div className="max-h-[70vh] space-y-4 overflow-y-auto p-2">
            {selectedEvents.length === 0 ? (
              <p className="px-2 py-8 text-center text-sm text-muted-foreground">
                Sin fechas este día. Elige otro día en el calendario.
              </p>
            ) : (
              CALENDAR_EVENT_KINDS.map((kind) => {
                const list = selectedEvents.filter((e) => e.kind === kind);
                if (list.length === 0) return null;
                // Solo rentas (se cobran) y prediales (se pagan) tienen saldo.
                const pending =
                  kind === "RENT" || kind === "PREDIAL"
                    ? list
                        .filter((e) => e.status === "pending" || e.status === "overdue")
                        .reduce((acc, e) => acc + (e.amount ?? 0), 0)
                    : 0;
                return (
                  <div key={kind}>
                    <p className="flex items-center justify-between px-2 pb-1 text-xs font-medium text-muted-foreground">
                      <span>
                        {list.length === 1 ? CALENDAR_KIND_LABEL[kind].one : CALENDAR_KIND_LABEL[kind].many} (
                        {list.length})
                      </span>
                      {pending > 0 ? (
                        <span className="tabular-nums">
                          {formatMXN(pending)} {kind === "RENT" ? "por cobrar" : "por pagar"}
                        </span>
                      ) : null}
                    </p>
                    {list.map((e) => (
                      <EventRow key={e.id} event={e} />
                    ))}
                  </div>
                );
              })
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

function DayCell({
  day,
  events,
  isToday,
  isSelected,
  onSelect,
}: {
  day: CalendarDay;
  events: CalendarEvent[];
  isToday: boolean;
  isSelected: boolean;
  onSelect: () => void;
}) {
  // Un renglón por tipo: si hay varios del mismo tipo se resumen ("12 rentas").
  const chips = CALENDAR_EVENT_KINDS.flatMap((kind) => {
    const list = events.filter((e) => e.kind === kind);
    if (list.length === 0) return [];
    const overdue = list.some((e) => e.status === "overdue");
    const allPaid = list.every((e) => e.status === "paid");
    const first = list[0];
    const label =
      list.length === 1 && first
        ? kind === "PREDIAL"
          ? first.title.replace(/^Predial · /, "Predial ")
          : first.title
        : `${list.length} ${CALENDAR_KIND_LABEL[kind].chip}`;
    return [{ kind, label, overdue, allPaid, count: list.length }];
  });

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      aria-label={`${formatDate(day.date)}: ${events.length} fechas`}
      className={cn(
        "flex min-h-16 flex-col gap-1 border-b border-r p-1 text-left transition-colors [&:nth-child(7n)]:border-r-0 @2xl:min-h-28 @2xl:p-1.5",
        day.inMonth ? "bg-card hover:bg-muted/40" : "bg-muted/20 text-muted-foreground hover:bg-muted/40",
        isSelected && "bg-primary/5 ring-2 ring-inset ring-primary/40",
      )}
    >
      <span
        className={cn(
          "flex size-6 items-center justify-center rounded-full text-xs tabular-nums",
          isToday ? "bg-primary font-semibold text-primary-foreground" : day.inMonth ? "font-medium" : "",
        )}
      >
        {day.day}
      </span>
      {/* Narrow card: one dot per type (with the count); wide card: labeled chips. */}
      {chips.length > 0 ? (
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 px-0.5 @2xl:hidden">
          {chips.map((c) => (
            <span
              key={c.kind}
              className={cn(
                "inline-flex items-center gap-0.5 text-[10px] font-medium tabular-nums",
                c.overdue
                  ? "text-red-700 dark:text-red-400"
                  : c.allPaid
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "size-2 rounded-full",
                  KIND_DOT[c.kind],
                  c.overdue && "ring-2 ring-red-500/70",
                )}
                aria-hidden
              />
              {c.count > 1 ? c.count : null}
            </span>
          ))}
        </span>
      ) : null}
      {chips.slice(0, MAX_CHIPS).map((c) => (
        <span
          key={c.kind}
          className={cn(
            "hidden min-w-0 items-center gap-1 rounded px-1 py-0.5 text-[11px] leading-tight @2xl:flex",
            c.overdue
              ? "bg-red-500/10 text-red-700 dark:text-red-400"
              : c.allPaid
                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                : "bg-muted text-foreground",
          )}
        >
          <span className={cn("size-1.5 shrink-0 rounded-full", KIND_DOT[c.kind])} aria-hidden />
          <span className="line-clamp-2">{c.label}</span>
        </span>
      ))}
      {chips.length > MAX_CHIPS ? (
        <span className="hidden px-1 text-[11px] text-muted-foreground @2xl:block">
          +{chips.length - MAX_CHIPS} más
        </span>
      ) : null}
    </button>
  );
}

function SummaryTile({
  icon: Icon,
  label,
  value,
  sub,
  tone = "default",
}: {
  icon: typeof HandCoins;
  label: string;
  value: string;
  sub: string;
  tone?: "default" | "warning" | "danger";
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-card p-4 shadow-sm">
      <span
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-lg",
          tone === "danger" && "bg-red-500/10 text-red-600 dark:text-red-400",
          tone === "warning" && "bg-amber-500/15 text-amber-700 dark:text-amber-400",
          tone === "default" && "bg-primary/10 text-primary",
        )}
      >
        <Icon className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="text-xl font-semibold tabular-nums leading-tight">{value}</p>
        <p className="truncate text-xs text-muted-foreground">{sub}</p>
      </div>
    </div>
  );
}
