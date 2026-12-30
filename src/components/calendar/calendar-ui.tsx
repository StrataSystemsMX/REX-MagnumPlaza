import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import {
  CALENDAR_KIND_LABEL,
  type CalendarEvent,
  type CalendarEventKind,
  type CalendarEventStatus,
} from "@/shared/calendar";
import { formatMXN } from "@/shared/format-currency";
import { cn } from "@/shared/utils";

// Piezas visuales compartidas por el calendario y "Próximos vencimientos" del
// dashboard. Sin "use client": se pueden renderizar en servidor o en cliente.

/** Color de cada tipo de fecha (punto y acento). */
export const KIND_DOT: Record<CalendarEventKind, string> = {
  RENT: "bg-sky-500",
  PREDIAL: "bg-amber-500",
  CONTRACT_END: "bg-violet-500",
  INSURANCE: "bg-teal-500",
};

const STATUS_LABEL: Record<Exclude<CalendarEventStatus, "info">, string> = {
  paid: "Pagado",
  pending: "Pendiente",
  overdue: "Vencido",
};

export function StatusPill({ event }: { event: CalendarEvent }) {
  if (event.status === "info") {
    return (
      <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
        {CALENDAR_KIND_LABEL[event.kind].one}
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
        event.status === "paid" && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
        event.status === "pending" && "bg-muted text-foreground",
        event.status === "overdue" && "bg-red-500/10 text-red-700 dark:text-red-400",
      )}
    >
      {event.status === "paid" ? <CheckCircle2 className="size-3" /> : null}
      {STATUS_LABEL[event.status]}
    </span>
  );
}

export function EventRow({ event, showKind = false }: { event: CalendarEvent; showKind?: boolean }) {
  return (
    <Link
      href={event.href}
      className="group flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted/60"
    >
      <span className={cn("size-2 shrink-0 rounded-full", KIND_DOT[event.kind])} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium group-hover:underline">{event.title}</p>
        <p className="truncate text-xs text-muted-foreground">
          {showKind ? `${CALENDAR_KIND_LABEL[event.kind].one} · ` : ""}
          {event.subtitle}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {event.amount !== null ? (
          <span className="text-sm tabular-nums">{formatMXN(event.amount)}</span>
        ) : null}
        <StatusPill event={event} />
      </div>
    </Link>
  );
}
