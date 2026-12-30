import { legalEntityPropertyFilter } from "@/server/auth/active-legal-entity";
import { requireAuth } from "@/server/auth/get-session";
import { prisma } from "@/server/prisma/client";
import { computeBalance } from "@/server/services/rent-status";
import {
  dueStatus,
  summarizePredial,
  toIsoDate,
  type CalendarEvent,
  type PredialSummary,
} from "@/shared/calendar";
import { CURRENT_CONTRACT_STATUSES } from "@/shared/constants/contract-statuses";
import { unitWithProperty } from "@/shared/i18n/unit-label";

/**
 * Fechas de la operación en un rango [from, to): vencimiento de cada renta,
 * vencimiento del predial, fin de contratos vigentes y vencimiento de pólizas
 * de seguro. `legalEntityId` limita a los inmuebles donde esa razón social es
 * dueña o administradora (null = todas).
 */
export async function getCalendarEvents(
  range: { from: Date; to: Date },
  legalEntityId: string | null,
  now: Date = new Date(),
): Promise<CalendarEvent[]> {
  const { tenantId } = await requireAuth();
  const propertyScope = { tenantId, ...legalEntityPropertyFilter(legalEntityId) };
  const dateRange = { gte: range.from, lt: range.to };
  const today = toIsoDate(now);

  const [rents, cadastrals, contracts, insured] = await Promise.all([
    prisma.rent.findMany({
      where: { tenantId, dueDate: dateRange, contract: { unit: { property: propertyScope } } },
      orderBy: { dueDate: "asc" },
      select: {
        id: true,
        dueDate: true,
        status: true,
        amountDue: true,
        amountPaid: true,
        amountWaived: true,
        lateFeeAccrued: true,
        contract: {
          select: {
            id: true,
            lessee: { select: { legalName: true } },
            unit: {
              select: {
                code: true,
                name: true,
                childUnits: { select: { code: true } },
                property: { select: { name: true, type: true } },
              },
            },
          },
        },
      },
    }),
    prisma.cadastralPayment.findMany({
      where: { tenantId, dueDate: dateRange, property: propertyScope },
      select: {
        id: true,
        dueDate: true,
        isPaid: true,
        totalAmount: true,
        paidAmount: true,
        paidByThirdPartyName: true,
        payerEntity: { select: { code: true } },
        property: { select: { id: true, name: true, cadastralKey: true } },
      },
    }),
    prisma.contract.findMany({
      where: {
        tenantId,
        status: { in: CURRENT_CONTRACT_STATUSES },
        endDate: dateRange,
        unit: { property: propertyScope },
      },
      select: {
        id: true,
        endDate: true,
        monthlyAmount: true,
        lessee: { select: { legalName: true } },
        unit: {
          select: {
            code: true,
            name: true,
            childUnits: { select: { code: true } },
            property: { select: { name: true, type: true } },
          },
        },
      },
    }),
    prisma.property.findMany({
      where: { ...propertyScope, isActive: true, insuranceExpiresAt: dateRange },
      select: { id: true, name: true, insuranceExpiresAt: true, insuranceProvider: true },
    }),
  ]);

  const events: CalendarEvent[] = [];

  for (const r of rents) {
    const date = toIsoDate(r.dueDate);
    const settled = r.status === "PAID" || r.status === "WAIVED";
    const balance = computeBalance(r.amountDue, r.amountPaid, r.amountWaived, r.lateFeeAccrued);
    events.push({
      id: `rent:${r.id}`,
      kind: "RENT",
      date,
      title: r.contract.lessee.legalName,
      subtitle: unitWithProperty(r.contract.unit),
      amount: settled ? r.amountDue.toNumber() : Math.max(balance.toNumber(), 0),
      status: dueStatus(settled, date, today),
      href: `/contracts/${r.contract.id}`,
    });
  }

  for (const c of cadastrals) {
    const date = toIsoDate(c.dueDate);
    events.push({
      id: `predial:${c.id}`,
      kind: "PREDIAL",
      date,
      title: `Predial · ${c.property.name}`,
      subtitle: predialPayerLabel(c) ?? (c.property.cadastralKey ? `Clave ${c.property.cadastralKey}` : ""),
      amount: c.isPaid
        ? (c.paidAmount ?? c.totalAmount)?.toNumber() ?? null
        : c.totalAmount?.toNumber() ?? null,
      status: dueStatus(c.isPaid, date, today),
      href: `/plazas/${c.property.id}?tab=predial`,
    });
  }

  for (const c of contracts) {
    events.push({
      id: `contract:${c.id}`,
      kind: "CONTRACT_END",
      date: toIsoDate(c.endDate),
      title: c.lessee.legalName,
      subtitle: unitWithProperty(c.unit),
      amount: c.monthlyAmount.toNumber(),
      status: "info",
      href: `/contracts/${c.id}`,
    });
  }

  for (const p of insured) {
    if (!p.insuranceExpiresAt) continue;
    events.push({
      id: `insurance:${p.id}`,
      kind: "INSURANCE",
      date: toIsoDate(p.insuranceExpiresAt),
      title: p.name,
      subtitle: p.insuranceProvider ? `Póliza ${p.insuranceProvider}` : "Póliza de seguro",
      amount: null,
      status: "info",
      href: `/plazas/${p.id}?tab=seguro`,
    });
  }

  return events.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
}

function predialPayerLabel(c: {
  payerEntity: { code: string } | null;
  paidByThirdPartyName: string | null;
}): string | null {
  if (c.payerEntity) return `Paga ${c.payerEntity.code}`;
  if (c.paidByThirdPartyName) return `Lo paga ${c.paidByThirdPartyName}`;
  return null;
}

/** Prediales del año: cuántos inmuebles ya pagaron y cuáles faltan. */
export async function getPredialSummary(
  year: number,
  legalEntityId: string | null,
  now: Date = new Date(),
): Promise<PredialSummary> {
  const { tenantId } = await requireAuth();
  const properties = await prisma.property.findMany({
    where: {
      tenantId,
      isActive: true,
      // Dos OR distintos (razón social y "paga predial"): van en un AND.
      AND: [
        legalEntityPropertyFilter(legalEntityId),
        { OR: [{ cadastralKey: { not: null } }, { cadastralPayments: { some: { year } } }] },
      ],
    },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      cadastralKey: true,
      cadastralPayments: {
        where: { year },
        take: 1,
        select: {
          isPaid: true,
          totalAmount: true,
          paidAmount: true,
          dueDate: true,
          paidByThirdPartyName: true,
          payerEntity: { select: { code: true } },
        },
      },
    },
  });

  return summarizePredial(
    properties.map((p) => {
      const r = p.cadastralPayments[0];
      return {
        propertyId: p.id,
        propertyName: p.name,
        // Una clave vacía no cuenta como clave catastral.
        cadastralKey: p.cadastralKey?.trim() ? p.cadastralKey : null,
        record: r
          ? {
              isPaid: r.isPaid,
              totalAmount: r.totalAmount?.toNumber() ?? null,
              paidAmount: r.paidAmount?.toNumber() ?? null,
              dueDate: toIsoDate(r.dueDate),
              payerLabel: predialPayerLabel(r),
            }
          : null,
      };
    }),
    toIsoDate(now),
  );
}

export interface MonthlyRentTotals {
  /** 0 = enero. */
  month: number;
  /** Renta del mes menos lo condonado. */
  expected: number;
  collected: number;
}

/** Rentas de cada mes del año: lo que se esperaba cobrar y lo que ya se cobró. */
export async function getRentTotalsByMonth(
  year: number,
  legalEntityId: string | null,
): Promise<MonthlyRentTotals[]> {
  const { tenantId } = await requireAuth();
  const groups = await prisma.rent.groupBy({
    by: ["period"],
    where: {
      tenantId,
      period: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) },
      contract: { unit: { property: { tenantId, ...legalEntityPropertyFilter(legalEntityId) } } },
    },
    _sum: { amountDue: true, amountPaid: true, amountWaived: true },
  });

  const months: MonthlyRentTotals[] = Array.from({ length: 12 }, (_, month) => ({
    month,
    expected: 0,
    collected: 0,
  }));
  for (const g of groups) {
    const m = months[g.period.getUTCMonth()];
    if (!m) continue;
    const due = g._sum.amountDue?.toNumber() ?? 0;
    const waived = g._sum.amountWaived?.toNumber() ?? 0;
    m.expected += due - waived;
    m.collected += g._sum.amountPaid?.toNumber() ?? 0;
  }
  return months;
}
