import { Prisma } from "@/generated/prisma/client";
import type {
  ContractStatus,
  ContractType,
  DocumentType,
  PaymentMethod,
  PropertyStatus,
  PropertyType,
  RentStatus,
  UnitStatus,
} from "@/generated/prisma/enums";
import { requireAuth } from "@/server/auth/get-session";
import { prisma } from "@/server/prisma/client";
import { daysSinceEnd } from "@/server/services/contract-lifecycle";
import { allocateUnitNet, ZERO } from "@/server/services/kpi-queries-helpers";
import { computeBalance, computeRentStatus } from "@/server/services/rent-status";
import { CURRENT_CONTRACT_STATUSES } from "@/shared/constants/contract-statuses";
import { formatMXN } from "@/shared/format-currency";
import { formatDate } from "@/shared/format-date";
import { isPlaza, unitCode } from "@/shared/i18n/unit-label";

/**
 * Todo lo de un inmueble en una sola consulta para su página de detalle
 * (/plazas/[id]): locales, contratos, cobranza y pagos, predial, egresos,
 * mantenimiento, seguro, documentos y alertas. Predial, egresos y
 * mantenimientos se cargan aparte con las consultas de sus módulos para
 * reutilizar sus diálogos tal cual.
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const EXPIRING_WINDOW_DAYS = 60;
const INSURANCE_WINDOW_DAYS = 60;

const num = (v: Prisma.Decimal | number | string | null | undefined): number =>
  v === null || v === undefined ? 0 : Number(v);

export interface PropertyDetailUnit {
  id: string;
  code: string;
  label: string;
  name: string | null;
  area: number | null;
  status: UnitStatus;
  estimatedRent: number | null;
  isGroupedChild: boolean;
  contract: {
    id: string;
    status: ContractStatus;
    monthlyAmount: number;
    startDate: Date;
    endDate: Date;
    lesseeId: string;
    lesseeName: string;
  } | null;
  /** Adeudo vencido con intereses (computeBalance). */
  overdueBalance: number;
  yearIncome: number;
  /**
   * Ingreso neto del año: cobrado − su mantenimiento − su parte (por m²) de los
   * gastos comunes. Null en locales agrupados: su neto va en el principal.
   */
  yearNet: number | null;
}

export interface PropertyDetailContract {
  id: string;
  status: ContractStatus;
  type: ContractType;
  unitId: string;
  unitLabel: string;
  lesseeId: string;
  lesseeName: string;
  startDate: Date;
  endDate: Date;
  monthlyAmount: number;
  guaranteeAmount: number;
  autoRenew: boolean;
  /** Días para el fin (negativo si ya pasó). */
  daysToEnd: number;
  overdueBalance: number;
  canRenew: boolean;
}

export interface PropertyDetailRent {
  id: string;
  contractId: string;
  unitId: string;
  unitLabel: string;
  lesseeName: string;
  period: Date;
  dueDate: Date;
  amountDue: string;
  amountPaid: string;
  amountWaived: string;
  lateFeeAccrued: number;
  balance: number;
  /** Estado calculado al momento (no depende de que haya corrido el cron). */
  status: RentStatus;
}

export interface PropertyDetailPayment {
  id: string;
  paymentDate: Date;
  amount: number;
  method: PaymentMethod;
  reference: string | null;
  lesseeName: string;
  unitLabel: string;
  period: Date;
  contractId: string;
}

export interface PropertyDetailDocument {
  id: string;
  filename: string;
  url: string;
  type: DocumentType;
  createdAt: Date;
  source: string;
}

export interface PropertyAlert {
  tone: "danger" | "warning" | "info";
  title: string;
  detail: string;
  href?: string;
  tab?: string;
}

export interface PropertyMonthRow {
  month: number; // 0-11
  income: number;
  expenses: number;
  predial: number;
}

export async function getPropertyDetail(propertyId: string, year: number) {
  const { tenantId } = await requireAuth();
  const now = new Date();
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const yearEnd = new Date(Date.UTC(year + 1, 0, 1));

  const property = await prisma.property.findFirst({
    where: { id: propertyId, tenantId, isActive: true },
    select: {
      id: true,
      name: true,
      type: true,
      status: true,
      address: true,
      cadastralKey: true,
      latitude: true,
      longitude: true,
      totalArea: true,
      notes: true,
      insuranceProvider: true,
      insurancePolicyNumber: true,
      insuranceExpiresAt: true,
      ownerEntity: { select: { id: true, code: true, legalName: true } },
      managerEntity: { select: { id: true, code: true, legalName: true } },
      documents: {
        where: { type: "PROPERTY_PHOTO" },
        orderBy: [{ sortOrder: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
        take: 50,
        select: { id: true, url: true, filename: true },
      },
    },
  });
  if (!property) return null;

  const plaza = isPlaza(property.type);

  const units = await prisma.unit.findMany({
    where: { tenantId, propertyId, isActive: true },
    orderBy: { code: "asc" },
    select: {
      id: true,
      code: true,
      name: true,
      area: true,
      status: true,
      estimatedRent: true,
      parentUnitId: true,
      childUnits: { where: { isActive: true }, select: { code: true }, orderBy: { code: "asc" } },
    },
  });
  const unitIds = units.map((u) => u.id);
  const unitLabelById = new Map(
    units.map((u) => [u.id, plaza ? unitCode(u) : property.name]),
  );

  const [
    contractsRaw,
    rentsRaw,
    paymentsRaw,
    contractDocs,
    cadastralDocs,
    expensesAgg,
    cadastralAgg,
    ownerMaintenance,
  ] = await Promise.all([
      prisma.contract.findMany({
        where: { tenantId, unitId: { in: unitIds } },
        orderBy: [{ startDate: "desc" }],
        select: {
          id: true,
          status: true,
          type: true,
          unitId: true,
          startDate: true,
          endDate: true,
          monthlyAmount: true,
          guaranteeAmount: true,
          autoRenew: true,
          lessee: { select: { id: true, legalName: true } },
        },
      }),
      // Rentas del año + cualquier renta anterior que siga con saldo.
      prisma.rent.findMany({
        where: {
          tenantId,
          contract: { unitId: { in: unitIds } },
          OR: [
            { period: { gte: yearStart, lt: yearEnd } },
            { period: { lt: yearStart }, status: { notIn: ["PAID", "WAIVED"] } },
          ],
        },
        orderBy: [{ period: "asc" }],
        select: {
          id: true,
          contractId: true,
          period: true,
          dueDate: true,
          amountDue: true,
          amountPaid: true,
          amountWaived: true,
          lateFeeAccrued: true,
          status: true,
          contract: { select: { unitId: true, lessee: { select: { legalName: true } } } },
        },
      }),
      prisma.payment.findMany({
        where: {
          tenantId,
          paymentDate: { gte: yearStart, lt: yearEnd },
          rent: { contract: { unitId: { in: unitIds } } },
        },
        orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
        select: {
          id: true,
          paymentDate: true,
          amount: true,
          method: true,
          reference: true,
          rent: {
            select: {
              period: true,
              contractId: true,
              contract: { select: { unitId: true, lessee: { select: { legalName: true } } } },
            },
          },
        },
      }),
      prisma.document.findMany({
        where: { tenantId, contract: { unitId: { in: unitIds } } },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          filename: true,
          url: true,
          type: true,
          createdAt: true,
          contract: { select: { lessee: { select: { legalName: true } } } },
        },
      }),
      prisma.document.findMany({
        where: { tenantId, cadastralPayment: { propertyId } },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
          id: true,
          filename: true,
          url: true,
          type: true,
          createdAt: true,
          cadastralPayment: { select: { year: true } },
        },
      }),
      prisma.expense.findMany({
        where: {
          tenantId,
          propertyId,
          expenseDate: { gte: yearStart, lt: yearEnd },
          isNotRequired: false,
        },
        select: { amount: true, expenseDate: true, notes: true },
      }),
      prisma.cadastralPayment.findMany({
        where: {
          tenantId,
          propertyId,
          isPaid: true,
          paymentDate: { gte: yearStart, lt: yearEnd },
        },
        select: { paidAmount: true, totalAmount: true, paymentDate: true, paidByThirdPartyName: true },
      }),
      // Mantenimiento completado en el año a cargo del dueño (neto por local).
      prisma.maintenance.findMany({
        where: {
          tenantId,
          propertyId,
          status: "COMPLETED",
          responsibility: { not: "LESSEE" },
          completedDate: { gte: yearStart, lt: yearEnd },
        },
        select: { unitId: true, cost: true },
      }),
    ]);

  // ---- Rentas: estado y saldo calculados al momento ------------------------
  const rents: PropertyDetailRent[] = rentsRaw.map((r) => {
    const balance = computeBalance(r.amountDue, r.amountPaid, r.amountWaived, r.lateFeeAccrued);
    const status =
      r.status === "WAIVED" && balance.lte(0)
        ? "WAIVED"
        : computeRentStatus(r.amountPaid, r.amountDue, r.dueDate, now, r.amountWaived);
    return {
      id: r.id,
      contractId: r.contractId,
      unitId: r.contract.unitId,
      unitLabel: unitLabelById.get(r.contract.unitId) ?? "",
      lesseeName: r.contract.lessee.legalName,
      period: r.period,
      dueDate: r.dueDate,
      amountDue: r.amountDue.toString(),
      amountPaid: r.amountPaid.toString(),
      amountWaived: r.amountWaived.toString(),
      lateFeeAccrued: num(r.lateFeeAccrued),
      balance: Math.max(0, balance.toNumber()),
      status,
    };
  });
  const overdueRents = rents.filter(
    (r) => r.balance > 0.005 && r.dueDate.getTime() < now.getTime(),
  );
  const overdueByUnit = new Map<string, number>();
  const overdueByContract = new Map<string, number>();
  for (const r of overdueRents) {
    overdueByUnit.set(r.unitId, (overdueByUnit.get(r.unitId) ?? 0) + r.balance);
    overdueByContract.set(r.contractId, (overdueByContract.get(r.contractId) ?? 0) + r.balance);
  }

  // ---- Pagos --------------------------------------------------------------
  const payments: PropertyDetailPayment[] = paymentsRaw.map((p) => ({
    id: p.id,
    paymentDate: p.paymentDate,
    amount: num(p.amount),
    method: p.method,
    reference: p.reference,
    lesseeName: p.rent.contract.lessee.legalName,
    unitLabel: unitLabelById.get(p.rent.contract.unitId) ?? "",
    period: p.rent.period,
    contractId: p.rent.contractId,
  }));
  const incomeByUnit = new Map<string, number>();
  for (const p of paymentsRaw) {
    const uid = p.rent.contract.unitId;
    incomeByUnit.set(uid, (incomeByUnit.get(uid) ?? 0) + num(p.amount));
  }

  // ---- Neto por local: mismo reparto que el KPI "Rentabilidad por local" ----
  const incomeDecByUnit = new Map<string, Prisma.Decimal>();
  for (const p of paymentsRaw) {
    const uid = p.rent.contract.unitId;
    incomeDecByUnit.set(uid, (incomeDecByUnit.get(uid) ?? ZERO).plus(p.amount));
  }
  const directCostByUnit = new Map<string, Prisma.Decimal>();
  let sharedCost = ZERO;
  for (const m of ownerMaintenance) {
    const cost = m.cost ?? ZERO;
    if (m.unitId) {
      directCostByUnit.set(m.unitId, (directCostByUnit.get(m.unitId) ?? ZERO).plus(cost));
    } else {
      sharedCost = sharedCost.plus(cost);
    }
  }
  // Los egresos generados desde un mantenimiento ya se cuentan por su costo.
  for (const e of expensesAgg) {
    if (!e.notes?.includes("[maintenance:")) sharedCost = sharedCost.plus(e.amount);
  }
  for (const c of cadastralAgg) {
    if (!c.paidByThirdPartyName) sharedCost = sharedCost.plus(c.paidAmount ?? c.totalAmount ?? ZERO);
  }
  const netByUnit = new Map(
    allocateUnitNet(
      units.map((u) => ({ id: u.id, propertyId, area: u.area, parentUnitId: u.parentUnitId })),
      incomeDecByUnit,
      directCostByUnit,
      new Map([[propertyId, sharedCost]]),
    ).map((n) => [n.unitId, n.net.toNumber()]),
  );

  // ---- Contratos ----------------------------------------------------------
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const currentIds = new Set<string>();
  const contracts: PropertyDetailContract[] = contractsRaw.map((c) => {
    const takenByOther = contractsRaw.some(
      (o) =>
        o.id !== c.id &&
        o.unitId === c.unitId &&
        CURRENT_CONTRACT_STATUSES.includes(o.status),
    );
    return {
      id: c.id,
      status: c.status,
      type: c.type,
      unitId: c.unitId,
      unitLabel: unitLabelById.get(c.unitId) ?? "",
      lesseeId: c.lessee.id,
      lesseeName: c.lessee.legalName,
      startDate: c.startDate,
      endDate: c.endDate,
      monthlyAmount: num(c.monthlyAmount),
      guaranteeAmount: num(c.guaranteeAmount),
      autoRenew: c.autoRenew,
      daysToEnd: Math.round((c.endDate.getTime() - today) / MS_PER_DAY),
      overdueBalance: overdueByContract.get(c.id) ?? 0,
      canRenew:
        c.status === "ACTIVE" ||
        c.status === "PENDING_RENEWAL" ||
        (c.status === "EXPIRED" && !takenByOther),
    };
  });
  // Contrato actual por local: vigente o en renovación, el que arrancó primero.
  const currentByUnit = new Map<string, PropertyDetailContract>();
  for (const c of [...contracts].sort((a, b) => a.startDate.getTime() - b.startDate.getTime())) {
    if (!CURRENT_CONTRACT_STATUSES.includes(c.status)) continue;
    if (!currentByUnit.has(c.unitId)) {
      currentByUnit.set(c.unitId, c);
      currentIds.add(c.id);
    }
  }
  // Vigentes primero; luego borradores; luego historial por fecha.
  const statusRank: Record<ContractStatus, number> = {
    ACTIVE: 0,
    PENDING_RENEWAL: 0,
    DRAFT: 1,
    EXPIRED: 2,
    TERMINATED: 2,
    CANCELLED: 3,
  };
  contracts.sort(
    (a, b) =>
      statusRank[a.status] - statusRank[b.status] ||
      a.unitLabel.localeCompare(b.unitLabel, "es-MX", { numeric: true }) ||
      b.startDate.getTime() - a.startDate.getTime(),
  );

  // ---- Locales --------------------------------------------------------------
  const detailUnits: PropertyDetailUnit[] = units.map((u) => {
    const c = currentByUnit.get(u.id) ?? null;
    return {
      id: u.id,
      code: u.code,
      label: unitLabelById.get(u.id) ?? u.code,
      name: u.name,
      area: u.area,
      status: u.status,
      estimatedRent: u.estimatedRent !== null ? num(u.estimatedRent) : null,
      isGroupedChild: u.parentUnitId !== null,
      contract: c
        ? {
            id: c.id,
            status: c.status,
            monthlyAmount: c.monthlyAmount,
            startDate: c.startDate,
            endDate: c.endDate,
            lesseeId: c.lesseeId,
            lesseeName: c.lesseeName,
          }
        : null,
      overdueBalance: overdueByUnit.get(u.id) ?? 0,
      yearIncome: incomeByUnit.get(u.id) ?? 0,
      yearNet: netByUnit.get(u.id) ?? null,
    };
  });
  const countable = detailUnits.filter((u) => !u.isGroupedChild);
  const occupied = countable.filter((u) => u.contract !== null).length;

  // ---- Finanzas del año por mes --------------------------------------------
  const months: PropertyMonthRow[] = Array.from({ length: 12 }, (_, month) => ({
    month,
    income: 0,
    expenses: 0,
    predial: 0,
  }));
  for (const p of paymentsRaw) months[p.paymentDate.getUTCMonth()]!.income += num(p.amount);
  for (const e of expensesAgg) months[e.expenseDate.getUTCMonth()]!.expenses += num(e.amount);
  for (const c of cadastralAgg) {
    if (c.paymentDate) {
      months[c.paymentDate.getUTCMonth()]!.predial += num(c.paidAmount ?? c.totalAmount);
    }
  }
  const totals = months.reduce(
    (acc, m) => ({
      income: acc.income + m.income,
      expenses: acc.expenses + m.expenses,
      predial: acc.predial + m.predial,
    }),
    { income: 0, expenses: 0, predial: 0 },
  );
  const contractedMonthly = [...currentByUnit.values()]
    .filter((c) => c.endDate.getTime() >= today)
    .reduce((s, c) => s + c.monthlyAmount, 0);
  const overdueTotal = overdueRents.reduce((s, r) => s + r.balance, 0);

  // ---- Documentos -------------------------------------------------------------
  const documents: PropertyDetailDocument[] = [
    ...contractDocs.map((d) => ({
      id: d.id,
      filename: d.filename,
      url: d.url,
      type: d.type,
      createdAt: d.createdAt,
      source: d.contract ? `Contrato · ${d.contract.lessee.legalName}` : "Contrato",
    })),
    ...cadastralDocs.map((d) => ({
      id: d.id,
      filename: d.filename,
      url: d.url,
      type: d.type,
      createdAt: d.createdAt,
      source: d.cadastralPayment ? `Predial ${d.cadastralPayment.year}` : "Predial",
    })),
  ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  // ---- Alertas ----------------------------------------------------------------
  const alerts: PropertyAlert[] = [];
  if (overdueRents.length > 0) {
    const lessees = new Set(overdueRents.map((r) => r.lesseeName)).size;
    alerts.push({
      tone: "danger",
      title: `${formatMXN(overdueTotal)} de adeudo vencido`,
      detail: `${overdueRents.length} ${overdueRents.length === 1 ? "renta" : "rentas"} de ${lessees} ${lessees === 1 ? "inquilino" : "inquilinos"}`,
      tab: "cobranza",
    });
  }
  for (const c of contracts) {
    if (c.status === "PENDING_RENEWAL" && c.daysToEnd < 0) {
      alerts.push({
        tone: "warning",
        title: `${c.unitLabel} · ${c.lesseeName}: vencido, pendiente de renovación`,
        detail: `Terminó el ${formatDate(c.endDate)} (hace ${daysSinceEnd(c.endDate, now)} días). Renueva o termina el contrato.`,
        href: `/contracts/${c.id}?accion=renovar`,
      });
    } else if (
      c.status === "ACTIVE" &&
      c.daysToEnd >= 0 &&
      c.daysToEnd <= EXPIRING_WINDOW_DAYS
    ) {
      alerts.push({
        tone: "warning",
        title: `${c.unitLabel} · ${c.lesseeName}: vence en ${c.daysToEnd} días`,
        detail: `Fin del contrato: ${formatDate(c.endDate)}${c.autoRenew ? " · tiene renovación automática pactada" : ""}.`,
        href: `/contracts/${c.id}?accion=renovar`,
      });
    } else if (c.status === "DRAFT") {
      alerts.push({
        tone: "info",
        title: `${c.unitLabel} · ${c.lesseeName}: contrato en borrador`,
        detail: "Actívalo para generar las rentas mensuales.",
        href: `/contracts/${c.id}`,
      });
    }
  }
  if (property.insuranceExpiresAt) {
    const days = Math.floor((property.insuranceExpiresAt.getTime() - today) / MS_PER_DAY);
    if (days < 0) {
      alerts.push({
        tone: "danger",
        title: "Seguro vencido",
        detail: `La póliza venció el ${formatDate(property.insuranceExpiresAt)}.`,
        tab: "seguro",
      });
    } else if (days <= INSURANCE_WINDOW_DAYS) {
      alerts.push({
        tone: "warning",
        title: `Seguro vence en ${days} días`,
        detail: `Vencimiento: ${formatDate(property.insuranceExpiresAt)}.`,
        tab: "seguro",
      });
    }
  }

  return {
    property: {
      id: property.id,
      name: property.name,
      type: property.type as PropertyType,
      status: property.status as PropertyStatus,
      address: property.address,
      cadastralKey: property.cadastralKey,
      latitude: property.latitude,
      longitude: property.longitude,
      totalArea: property.totalArea,
      notes: property.notes,
      insuranceProvider: property.insuranceProvider,
      insurancePolicyNumber: property.insurancePolicyNumber,
      insuranceExpiresAt: property.insuranceExpiresAt,
      ownerEntity: property.ownerEntity,
      managerEntity: property.managerEntity,
      photos: property.documents,
      coverPhotoUrl: property.documents[0]?.url ?? null,
      isPlaza: plaza,
    },
    year,
    units: detailUnits,
    contracts,
    rents,
    overdueRents,
    payments,
    documents,
    alerts,
    months,
    summary: {
      totalUnits: countable.length,
      occupiedUnits: occupied,
      contractedMonthly,
      yearIncome: totals.income,
      yearExpenses: totals.expenses,
      yearPredial: totals.predial,
      yearNet: totals.income - totals.expenses - totals.predial,
      overdueTotal,
    },
  };
}

export type PropertyDetail = NonNullable<Awaited<ReturnType<typeof getPropertyDetail>>>;

/** Años con actividad del inmueble (rentas o egresos) para el selector. */
export async function getPropertyYears(propertyId: string): Promise<number[]> {
  const { tenantId } = await requireAuth();
  const [firstRent, lastRent] = await Promise.all([
    prisma.rent.findFirst({
      where: { tenantId, contract: { unit: { propertyId } } },
      orderBy: { period: "asc" },
      select: { period: true },
    }),
    prisma.rent.findFirst({
      where: { tenantId, contract: { unit: { propertyId } } },
      orderBy: { period: "desc" },
      select: { period: true },
    }),
  ]);
  const current = new Date().getUTCFullYear();
  const from = Math.min(firstRent?.period.getUTCFullYear() ?? current, current);
  const to = Math.max(lastRent?.period.getUTCFullYear() ?? current, current);
  const years: number[] = [];
  for (let y = to; y >= from; y--) years.push(y);
  return years;
}
