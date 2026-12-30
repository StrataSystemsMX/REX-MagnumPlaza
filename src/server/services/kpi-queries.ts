import { unstable_cache } from "next/cache";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/prisma/client";
import {
  allocateUnitNet,
  buildPeriod,
  computeAvgResolutionDays,
  computeAvgVacancyDays,
  computeCollectionRate,
  computeMaintenanceCostPerSqm,
  computeMrr,
  computeNetIncomePerUnit,
  computeOccupancyRate,
  computeOverdueRate,
  computeRenewalRate,
  computeTenantTurnover,
  dec,
  dueCutoff,
  snapshotAt,
  ZERO,
  type AllocationUnit,
  type KpiPeriod,
  type KpiSet,
  type ReportScope,
  type TenancyContract,
} from "@/server/services/kpi-queries-helpers";
import { SIGNED_CONTRACT_STATUSES } from "@/shared/constants/contract-statuses";

export type { KpiSet, KpiStatus, KpiValue, ReportScope } from "@/server/services/kpi-queries-helpers";

// ============================================================================
// Scope resolution
// ============================================================================

interface ScopeIds {
  propertyIds: string[];
  /** Todos los locales activos del alcance (los contratos cuelgan de ellos). */
  unitIds: string[];
  /** Locales que cuentan para ocupación: sin los agrupados bajo otro local. */
  countableUnitIds: string[];
  totalAreaM2: number;
  /**
   * Locales de los inmuebles del alcance, para repartir los gastos comunes en
   * la rentabilidad por local. En alcance de un local: todos los de su inmueble.
   */
  allocationUnits: AllocationUnit[];
}

const ALLOCATION_UNIT_SELECT = {
  id: true,
  propertyId: true,
  area: true,
  parentUnitId: true,
} as const;

async function resolveScopeIds(tenantId: string, scope: ReportScope): Promise<ScopeIds> {
  if (scope.type === "unit") {
    const unit = await prisma.unit.findFirst({
      where: { id: scope.id, tenantId, isActive: true },
      select: ALLOCATION_UNIT_SELECT,
    });
    if (!unit) {
      return { propertyIds: [], unitIds: [], countableUnitIds: [], totalAreaM2: 0, allocationUnits: [] };
    }
    const siblings = await prisma.unit.findMany({
      where: { tenantId, isActive: true, propertyId: unit.propertyId },
      select: ALLOCATION_UNIT_SELECT,
    });
    return {
      propertyIds: [unit.propertyId],
      unitIds: [unit.id],
      countableUnitIds: unit.parentUnitId ? [] : [unit.id],
      totalAreaM2: unit.area ?? 0,
      allocationUnits: siblings,
    };
  }

  let propertyWhere: Prisma.PropertyWhereInput = { tenantId, isActive: true };
  if (scope.type === "entity") {
    propertyWhere = {
      ...propertyWhere,
      OR: [{ ownerEntityId: scope.id }, { managerEntityId: scope.id }],
    };
  } else if (scope.type === "property") {
    propertyWhere = { ...propertyWhere, id: scope.id };
  }

  const props = await prisma.property.findMany({
    where: propertyWhere,
    select: { id: true, totalArea: true },
  });
  const propertyIds = props.map((p) => p.id);

  const units = await prisma.unit.findMany({
    where: { tenantId, isActive: true, propertyId: { in: propertyIds } },
    select: ALLOCATION_UNIT_SELECT,
  });

  // Área rentable: suma de los locales; si no la capturaron, el área del inmueble.
  const unitArea = units.reduce((sum, u) => sum + (u.area ?? 0), 0);
  const propertyArea = props.reduce((sum, p) => sum + (p.totalArea ?? 0), 0);

  return {
    propertyIds,
    unitIds: units.map((u) => u.id),
    countableUnitIds: units.filter((u) => !u.parentUnitId).map((u) => u.id),
    totalAreaM2: unitArea > 0 ? unitArea : propertyArea,
    allocationUnits: units,
  };
}

// ============================================================================
// Datos compartidos entre KPIs (una query por fuente)
// ============================================================================

async function loadTenancyContracts(
  tenantId: string,
  unitIds: string[],
): Promise<TenancyContract[]> {
  if (unitIds.length === 0) return [];
  return prisma.contract.findMany({
    where: { tenantId, unitId: { in: unitIds }, status: { not: "CANCELLED" } },
    select: {
      id: true,
      unitId: true,
      lesseeId: true,
      status: true,
      startDate: true,
      endDate: true,
    },
  });
}

/** Pagos recibidos en el periodo (hasta el corte) de los locales del alcance. */
async function loadPeriodPayments(tenantId: string, unitIds: string[], period: KpiPeriod) {
  if (unitIds.length === 0) return [];
  return prisma.payment.findMany({
    where: {
      tenantId,
      paymentDate: { gte: period.start, lt: period.cutoff },
      rent: { contract: { unitId: { in: unitIds } } },
    },
    select: { amount: true, rent: { select: { contract: { select: { unitId: true } } } } },
  });
}

/** Rentas que ya vencieron dentro del periodo, con sus pagos (para puntualidad). */
async function loadDueRents(tenantId: string, unitIds: string[], period: KpiPeriod) {
  if (unitIds.length === 0) return [];
  return prisma.rent.findMany({
    where: {
      tenantId,
      contract: { unitId: { in: unitIds } },
      dueDate: { gte: period.start, lt: dueCutoff(period) },
    },
    select: {
      amountDue: true,
      amountPaid: true,
      amountWaived: true,
      dueDate: true,
      payments: { select: { amount: true, paymentDate: true } },
    },
  });
}

/**
 * Mantenimiento completado en el periodo en los inmuebles del alcance (con
 * `unitId` = del local; sin él = de áreas comunes). El filtro de responsable se
 * aplica al calcular.
 */
async function loadCompletedMaintenance(tenantId: string, ids: ScopeIds, period: KpiPeriod) {
  if (ids.propertyIds.length === 0) return [];
  return prisma.maintenance.findMany({
    where: {
      tenantId,
      propertyId: { in: ids.propertyIds },
      status: "COMPLETED",
      completedDate: { gte: period.start, lt: period.cutoff },
    },
    select: {
      propertyId: true,
      unitId: true,
      cost: true,
      responsibility: true,
      createdAt: true,
      completedDate: true,
    },
  });
}

/**
 * Gastos comunes por inmueble en el periodo: egresos ligados al inmueble (sin
 * los generados desde un mantenimiento, que se cuentan por su costo) + predial
 * pagado por el grupo (no por terceros).
 */
async function loadSharedCostsByProperty(
  tenantId: string,
  propertyIds: string[],
  period: KpiPeriod,
): Promise<Map<string, Prisma.Decimal>> {
  const out = new Map<string, Prisma.Decimal>();
  if (propertyIds.length === 0) return out;

  const [expenses, cadastral] = await Promise.all([
    prisma.expense.groupBy({
      by: ["propertyId"],
      where: {
        tenantId,
        propertyId: { in: propertyIds },
        expenseDate: { gte: period.start, lt: period.cutoff },
        isNotRequired: false,
        NOT: { notes: { contains: "[maintenance:" } },
      },
      _sum: { amount: true },
    }),
    prisma.cadastralPayment.findMany({
      where: {
        tenantId,
        propertyId: { in: propertyIds },
        isPaid: true,
        paidByThirdPartyName: null,
        paymentDate: { gte: period.start, lt: period.cutoff },
      },
      select: { propertyId: true, paidAmount: true, totalAmount: true },
    }),
  ]);

  const add = (propertyId: string, amount: Prisma.Decimal) =>
    out.set(propertyId, (out.get(propertyId) ?? ZERO).plus(amount));
  for (const e of expenses) {
    if (e.propertyId) add(e.propertyId, dec(e._sum.amount));
  }
  for (const c of cadastral) add(c.propertyId, dec(c.paidAmount ?? c.totalAmount));
  return out;
}

// ============================================================================
// Public bundle function
// ============================================================================

export async function getKpiSet(
  tenantId: string,
  scope: ReportScope,
  year: number,
  month?: number,
): Promise<KpiSet> {
  const scopeKey = scope.type === "tenant" ? "tenant" : `${scope.type}:${scope.id}`;
  return unstable_cache(
    () => computeKpiSet(tenantId, scope, year, month),
    ["kpi-set-v4", tenantId, scopeKey, String(year), String(month ?? "")],
    { revalidate: 300, tags: [`kpi-${tenantId}`] },
  )();
}

async function computeKpiSet(
  tenantId: string,
  scope: ReportScope,
  year: number,
  month?: number,
): Promise<KpiSet> {
  const ids = await resolveScopeIds(tenantId, scope);
  const period = buildPeriod(year, month);
  const isUnit = scope.type === "unit";

  const safe = async <T,>(label: string, fn: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      console.error(`[kpi-queries] ${label}`, e);
      return fallback;
    }
  };

  const [contracts, payments, dueRents, maintenance, sharedCosts] = await Promise.all([
    safe("contracts", () => loadTenancyContracts(tenantId, ids.unitIds), []),
    safe("payments", () => loadPeriodPayments(tenantId, ids.unitIds, period), []),
    safe("rents", () => loadDueRents(tenantId, ids.unitIds, period), []),
    safe("maintenance", () => loadCompletedMaintenance(tenantId, ids, period), []),
    safe(
      "expenses",
      () => loadSharedCostsByProperty(tenantId, ids.propertyIds, period),
      new Map<string, Prisma.Decimal>(),
    ),
  ]);

  // Renta contratada vigente al corte (endDate es la medianoche del último día).
  const at = snapshotAt(period);
  const contractedNow = await safe(
    "currentContracts",
    () =>
      ids.unitIds.length === 0
        ? Promise.resolve([])
        : prisma.contract.findMany({
            where: {
              tenantId,
              unitId: { in: ids.unitIds },
              status: { in: SIGNED_CONTRACT_STATUSES },
              startDate: { lte: at },
              endDate: { gte: new Date(at.getTime() - 86_400_000) },
            },
            select: { monthlyAmount: true },
          }),
    [],
  );

  const ownerMaintenance = maintenance.filter((m) => m.responsibility !== "LESSEE");

  // Rentabilidad por local: cobros y mantenimiento del local van directo; el
  // mantenimiento de áreas comunes se suma a los gastos comunes del inmueble.
  const incomeByUnit = new Map<string, Prisma.Decimal>();
  for (const p of payments) {
    const unitId = p.rent.contract.unitId;
    incomeByUnit.set(unitId, (incomeByUnit.get(unitId) ?? ZERO).plus(dec(p.amount)));
  }
  const directCostByUnit = new Map<string, Prisma.Decimal>();
  const sharedCostByProperty = new Map(sharedCosts);
  for (const m of ownerMaintenance) {
    if (m.unitId) {
      directCostByUnit.set(m.unitId, (directCostByUnit.get(m.unitId) ?? ZERO).plus(dec(m.cost)));
    } else {
      sharedCostByProperty.set(
        m.propertyId,
        (sharedCostByProperty.get(m.propertyId) ?? ZERO).plus(dec(m.cost)),
      );
    }
  }
  const unitNets = allocateUnitNet(ids.allocationUnits, incomeByUnit, directCostByUnit, sharedCostByProperty);
  const scopedNets =
    scope.type === "unit" ? unitNets.filter((n) => n.memberIds.includes(scope.id)) : unitNets;

  const newContracts = contracts.filter(
    (c) =>
      c.status !== "DRAFT" &&
      c.startDate.getTime() >= period.start.getTime() &&
      c.startDate.getTime() < period.cutoff.getTime(),
  );
  const prevContracts = contracts
    .filter((c) => c.status !== "DRAFT" && c.status !== "ACTIVE" && c.status !== "PENDING_RENEWAL")
    .sort((a, b) => b.endDate.getTime() - a.endDate.getTime());

  return {
    occupancyRate: isUnit ? null : computeOccupancyRate(ids.countableUnitIds, contracts, at),
    avgVacancyDays: computeAvgVacancyDays(newContracts, prevContracts),
    mrr: computeMrr(payments, contractedNow, period),
    collectionRate: computeCollectionRate(dueRents),
    overdueRate: computeOverdueRate(dueRents),
    tenantTurnover: isUnit ? null : computeTenantTurnover(contracts, period),
    maintenanceCostPerSqm: isUnit
      ? null
      : computeMaintenanceCostPerSqm(
          ownerMaintenance.filter((m) => m.cost !== null),
          ids.totalAreaM2,
        ),
    roi: computeNetIncomePerUnit(scopedNets, period),
    renewalRate: computeRenewalRate(contracts, period),
    avgResolutionDays: isUnit ? null : computeAvgResolutionDays(maintenance),
  };
}
