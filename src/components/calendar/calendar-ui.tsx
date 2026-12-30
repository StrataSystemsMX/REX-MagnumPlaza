import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { ToneBadge, type Tone } from "@/components/shared/ToneBadge";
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

const STATUS_UI: Record<Exclude<CalendarEventStatus, "info">, { label: string; tone: Tone }> = {
  paid: { label: "Pagado", tone: "success" },
  pending: { label: "Pendiente", tone: "neutral" },
  overdue: { label: "Vencido", tone: "danger" },
};

export function StatusPill({ event }: { event: CalendarEvent }) {
  if (event.status === "info") {
    return <ToneBadge tone="muted">{CALENDAR_KIND_LABEL[event.kind].one}</ToneBadge>;
  }
  const ui = STATUS_UI[event.status];
  return (
    <ToneBadge tone={ui.tone} icon={event.status === "paid" ? CheckCircle2 : undefined}>
      {ui.label}
    </ToneBadge>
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
