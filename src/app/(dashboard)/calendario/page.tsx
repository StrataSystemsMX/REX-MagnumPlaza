import { CalendarView } from "@/components/calendar/CalendarView";
import { getActiveLegalEntityId } from "@/server/auth/active-legal-entity";
import { requireAuth } from "@/server/auth/get-session";
import { requireInternalRole } from "@/server/auth/permissions";
import { getCalendarEvents } from "@/server/services/calendar-queries";
import {
  buildMonthGrid,
  monthGridRange,
  monthParam,
  parseMonthParam,
  shiftMonth,
  toIsoDate,
} from "@/shared/calendar";
import { formatPeriodLong } from "@/shared/format-date";

// Calendario de la operación: cuándo se paga cada renta y cada predial, y
// cuándo terminan contratos y pólizas (pedido por Leo, 2026-12-30).
export default async function CalendarioPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string }>;
}) {
  const { dbUser } = await requireAuth();
  await requireInternalRole(dbUser.id);

  const { mes } = await searchParams;
  const now = new Date();
  const ym = parseMonthParam(mes, now);
  const legalEntityId = await getActiveLegalEntityId();
  const events = await getCalendarEvents(monthGridRange(ym), legalEntityId, now);

  return (
    <CalendarView
      key={monthParam(ym)}
      title={formatPeriodLong(new Date(Date.UTC(ym.year, ym.month, 1)))}
      weeks={buildMonthGrid(ym)}
      events={events}
      today={toIsoDate(now)}
      prevHref={`/calendario?mes=${monthParam(shiftMonth(ym, -1))}`}
      nextHref={`/calendario?mes=${monthParam(shiftMonth(ym, 1))}`}
      todayHref="/calendario"
    />
  );
}
