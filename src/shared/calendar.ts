import { formatDate } from "@/shared/format-date";

// Helpers puros del calendario y del resumen de prediales. Viven en shared para
// que los usen el servidor (queries), los Client Components y las pruebas.
//
// Las fechas del dominio son date-only en UTC: aquí se manejan como texto ISO
// "YYYY-MM-DD", que se compara y agrupa sin problemas de zona horaria.

export type CalendarEventKind = "RENT" | "PREDIAL" | "CONTRACT_END" | "INSURANCE";
export type CalendarEventStatus = "paid" | "pending" | "overdue" | "info";

export interface CalendarEvent {
  id: string;
  kind: CalendarEventKind;
  /** Día del evento, "YYYY-MM-DD". */
  date: string;
  title: string;
  subtitle: string;
  /** Monto a mostrar: saldo si está pendiente, monto total si ya se pagó. */
  amount: number | null;
  status: CalendarEventStatus;
  href: string;
}

export const CALENDAR_EVENT_KINDS: ReadonlyArray<CalendarEventKind> = [
  "RENT",
  "PREDIAL",
  "CONTRACT_END",
  "INSURANCE",
];

/** `chip`: forma corta para la celda del día ("29 contratos"). */
export const CALENDAR_KIND_LABEL: Record<
  CalendarEventKind,
  { one: string; many: string; chip: string }
> = {
  RENT: { one: "Renta", many: "Rentas", chip: "rentas" },
  PREDIAL: { one: "Predial", many: "Prediales", chip: "prediales" },
  CONTRACT_END: { one: "Fin de contrato", many: "Fines de contrato", chip: "contratos terminan" },
  INSURANCE: { one: "Vence seguro", many: "Seguros", chip: "seguros vencen" },
};

/** Lunes primero, como se usa en México. */
export const WEEKDAY_SHORT = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] as const;

export interface YearMonth {
  year: number;
  /** 0 = enero. */
  month: number;
}

export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** "2026-12" → { year: 2026, month: 11 }. Valor inválido → mes de `now`. */
export function parseMonthParam(value: string | undefined, now: Date = new Date()): YearMonth {
  const match = value ? /^(\d{4})-(\d{2})$/.exec(value) : null;
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    if (year >= 2000 && year <= 2100 && month >= 0 && month <= 11) return { year, month };
  }
  return { year: now.getUTCFullYear(), month: now.getUTCMonth() };
}

export function monthParam({ year, month }: YearMonth): string {
  return `${year}-${String(month + 1).padStart(2, "0")}`;
}

export function shiftMonth({ year, month }: YearMonth, delta: number): YearMonth {
  const d = new Date(Date.UTC(year, month + delta, 1));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
}

export interface CalendarDay {
  date: string;
  day: number;
  inMonth: boolean;
}

/**
 * Semanas completas (lunes a domingo) que cubren el mes: incluye los días del
 * mes anterior y siguiente que completan la primera y la última semana.
 */
export function buildMonthGrid({ year, month }: YearMonth): CalendarDay[][] {
  const first = new Date(Date.UTC(year, month, 1));
  const offset = (first.getUTCDay() + 6) % 7; // lunes = 0
  const start = new Date(Date.UTC(year, month, 1 - offset));
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const weekCount = Math.ceil((offset + daysInMonth) / 7);

  const weeks: CalendarDay[][] = [];
  for (let w = 0; w < weekCount; w++) {
    const week: CalendarDay[] = [];
    for (let d = 0; d < 7; d++) {
      const date = new Date(start.getTime() + (w * 7 + d) * 86_400_000);
      week.push({
        date: toIsoDate(date),
        day: date.getUTCDate(),
        inMonth: date.getUTCMonth() === month,
      });
    }
    weeks.push(week);
  }
  return weeks;
}

/** Rango [from, to) en UTC que cubre toda la cuadrícula del mes. */
export function monthGridRange(ym: YearMonth): { from: Date; to: Date } {
  const weeks = buildMonthGrid(ym);
  const firstDay = weeks[0]?.[0]?.date ?? toIsoDate(new Date(Date.UTC(ym.year, ym.month, 1)));
  const lastDay = weeks.at(-1)?.at(-1)?.date ?? firstDay;
  const from = new Date(`${firstDay}T00:00:00.000Z`);
  const to = new Date(new Date(`${lastDay}T00:00:00.000Z`).getTime() + 86_400_000);
  return { from, to };
}

/** "Mié 30 dic 2026" — encabezado de un día del calendario. */
export function formatDayHeading(iso: string): string {
  const weekday = WEEKDAY_SHORT[(new Date(`${iso}T00:00:00.000Z`).getUTCDay() + 6) % 7];
  return `${weekday} ${formatDate(iso)}`;
}

/** Pagado, vencido (la fecha ya pasó) o pendiente. */
export function dueStatus(isPaid: boolean, dueDate: string, today: string): CalendarEventStatus {
  if (isPaid) return "paid";
  return dueDate < today ? "overdue" : "pending";
}

export function groupEventsByDay(
  events: ReadonlyArray<CalendarEvent>,
): Map<string, CalendarEvent[]> {
  const map = new Map<string, CalendarEvent[]>();
  for (const e of events) {
    const list = map.get(e.date);
    if (list) list.push(e);
    else map.set(e.date, [e]);
  }
  return map;
}

// ─── Prediales ───────────────────────────────────────────────────────────────

export interface PredialPropertyInput {
  propertyId: string;
  propertyName: string;
  cadastralKey: string | null;
  /** Predial del año, si ya está registrado. */
  record: {
    isPaid: boolean;
    totalAmount: number | null;
    paidAmount: number | null;
    dueDate: string;
    payerLabel: string | null;
  } | null;
}

export interface PredialMissing {
  propertyId: string;
  propertyName: string;
  dueDate: string | null;
  amount: number | null;
  payerLabel: string | null;
  status: "overdue" | "pending" | "unregistered";
}

export interface PredialSummary {
  /** Inmuebles que pagan predial (con clave catastral o predial registrado). */
  total: number;
  paid: number;
  missing: PredialMissing[];
  overdue: number;
  paidAmount: number;
  pendingAmount: number;
}

/**
 * Resumen de prediales del año. Un inmueble paga predial si tiene clave
 * catastral o un predial registrado. Solo cuenta como pagado lo marcado como
 * pagado; lo demás (incluido lo que paga un tercero como JC) es faltante hasta
 * que alguien lo confirme (decisión de Leo, 2026-12-30).
 */
export function summarizePredial(
  properties: ReadonlyArray<PredialPropertyInput>,
  today: string,
): PredialSummary {
  const summary: PredialSummary = {
    total: 0,
    paid: 0,
    missing: [],
    overdue: 0,
    paidAmount: 0,
    pendingAmount: 0,
  };
  for (const p of properties) {
    if (!p.cadastralKey && !p.record) continue;
    summary.total += 1;
    const r = p.record;
    if (r?.isPaid) {
      summary.paid += 1;
      summary.paidAmount += r.paidAmount ?? r.totalAmount ?? 0;
      continue;
    }
    const status = r ? (r.dueDate < today ? "overdue" : "pending") : "unregistered";
    if (status === "overdue") summary.overdue += 1;
    summary.pendingAmount += r?.totalAmount ?? 0;
    summary.missing.push({
      propertyId: p.propertyId,
      propertyName: p.propertyName,
      dueDate: r?.dueDate ?? null,
      amount: r?.totalAmount ?? null,
      payerLabel: r?.payerLabel ?? null,
      status,
    });
  }
  // Primero lo vencido y lo que vence antes; al final lo que ni siquiera está registrado.
  summary.missing.sort((a, b) => {
    if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
    if (a.dueDate) return -1;
    if (b.dueDate) return 1;
    return a.propertyName.localeCompare(b.propertyName);
  });
  return summary;
}
