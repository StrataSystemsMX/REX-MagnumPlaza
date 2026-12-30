import { Prisma } from "@/generated/prisma/client";
import type { ContractStatus } from "@/generated/prisma/enums";
import { formatMXN, formatMXNCompact } from "@/shared/format-currency";

export const ZERO = new Prisma.Decimal(0);

export const dec = (v: Prisma.Decimal | number | string | null | undefined): Prisma.Decimal =>
  v === null || v === undefined ? ZERO : new Prisma.Decimal(v);

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Funciones puras de los 10 KPIs ejecutivos (dashboard, /reportes y detalle de
 * inmueble). Siguen la lista del cliente; ajustes confirmados por Leo el
 * 2026-12-26:
 *  - Ingreso mensual = lo COBRADO en el periodo (promedio mensual en vista
 *    anual); lo contratado va como detalle.
 *  - Cobranza puntual = rentas pagadas a tiempo ÷ rentas vencidas del periodo;
 *    el % del monto cobrado va como detalle.
 *  - Rotación = % de salidas; el detalle cuenta entradas y salidas.
 *  - Rentabilidad por local = ingreso neto promedio por local: cobrado − su
 *    mantenimiento − su parte (por m²) de los gastos comunes del inmueble
 *    (egresos ligados, predial y mantenimiento de áreas comunes).
 *  - Resolución = solo mantenimientos (no existe módulo de quejas).
 *
 * Ninguna depende de `Rent.status` (que solo avanza con el cron): todo se
 * calcula con montos y fechas.
 */

// ============================================================================
// Tipos públicos
// ============================================================================

export type ReportScope =
  | { type: "tenant" }
  | { type: "entity"; id: string }
  | { type: "property"; id: string }
  | { type: "unit"; id: string };

export type KpiStatus = "good" | "warning" | "bad" | "neutral";

export interface KpiValue {
  raw: number;
  formatted: string;
  detail: string | null;
  status: KpiStatus;
}

export interface KpiSet {
  occupancyRate: KpiValue | null;
  avgVacancyDays: KpiValue | null;
  mrr: KpiValue | null;
  collectionRate: KpiValue | null;
  overdueRate: KpiValue | null;
  tenantTurnover: KpiValue | null;
  maintenanceCostPerSqm: KpiValue | null;
  roi: KpiValue | null;
  renewalRate: KpiValue | null;
  avgResolutionDays: KpiValue | null;
}

type Money = Prisma.Decimal | number | string;

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

// ============================================================================
// Periodo — todos los KPIs usan el mismo rango. Pura.
// ============================================================================

export interface KpiPeriod {
  start: Date; // inclusive
  end: Date; // exclusive
  cutoff: Date; // min(now, end) — "hasta hoy"
}

export function buildPeriod(year: number, month?: number, now: Date = new Date()): KpiPeriod {
  const start = month
    ? new Date(Date.UTC(year, month - 1, 1))
    : new Date(Date.UTC(year, 0, 1));
  const end = month
    ? new Date(Date.UTC(year, month, 1))
    : new Date(Date.UTC(year + 1, 0, 1));
  return { start, end, cutoff: now < end ? now : end };
}

/** Medianoche UTC del corte: las rentas que vencen ese día aún no cuentan como vencidas. */
export function dueCutoff(period: KpiPeriod): Date {
  const c = period.cutoff;
  return new Date(Date.UTC(c.getUTCFullYear(), c.getUTCMonth(), c.getUTCDate()));
}

/** Instante para fotos de estado (ocupación): el corte, o el último instante del periodo. */
export function snapshotAt(period: KpiPeriod): Date {
  return period.cutoff < period.end ? period.cutoff : new Date(period.end.getTime() - 1);
}

/** Meses calendario del periodo transcurridos hasta el corte (mínimo 1). */
export function monthsElapsed(period: KpiPeriod): number {
  if (period.cutoff <= period.start) return 1;
  const last = snapshotAt(period);
  const months =
    (last.getUTCFullYear() - period.start.getUTCFullYear()) * 12 +
    (last.getUTCMonth() - period.start.getUTCMonth()) +
    1;
  return Math.max(1, months);
}

// ============================================================================
// KPI 1 — Tasa de ocupación (foto al corte)
// ============================================================================

export interface OccupancyContract {
  unitId: string;
  status: ContractStatus;
  startDate: Date;
  endDate: Date;
}

/**
 * Un local está ocupado en `at` si tiene un contrato firmado que lo cubre, o
 * uno pendiente de renovación (el inquilino sigue ahí aunque ya pasó su fin).
 */
export function isUnitOccupiedAt(contracts: ReadonlyArray<OccupancyContract>, at: Date): boolean {
  return contracts.some((c) => {
    if (c.status === "DRAFT" || c.status === "CANCELLED") return false;
    if (c.startDate.getTime() > at.getTime()) return false;
    return c.status === "PENDING_RENEWAL" || c.endDate.getTime() >= at.getTime() - MS_PER_DAY;
  });
}

export function computeOccupancyRate(
  unitIds: ReadonlyArray<string>,
  contracts: ReadonlyArray<OccupancyContract>,
  at: Date,
): KpiValue | null {
  const total = unitIds.length;
  if (total === 0) return null;

  const byUnit = new Map<string, OccupancyContract[]>();
  for (const c of contracts) byUnit.set(c.unitId, [...(byUnit.get(c.unitId) ?? []), c]);
  const rented = unitIds.filter((id) => isUnitOccupiedAt(byUnit.get(id) ?? [], at)).length;
  const rate = rented / total;

  return {
    raw: rate * 100,
    formatted: `${Math.round(rate * 100)}%`,
    detail: `${rented} de ${total} ${plural(total, "local rentado", "locales rentados")}`,
    status: rate >= 0.8 ? "good" : rate >= 0.6 ? "warning" : "bad",
  };
}

// ============================================================================
// KPI 2 — Tiempo promedio de vacancia
// ============================================================================

export interface VacancyNewContract {
  unitId: string;
  lesseeId: string;
  startDate: Date;
}

export interface VacancyPrevContract {
  unitId: string;
  lesseeId: string;
  endDate: Date;
}

/**
 * Días sin inquilino entre el fin del contrato anterior y el inicio del nuevo,
 * en el mismo local. Las renovaciones (mismo inquilino) no son vacancia.
 * `prevContracts` debe venir ordenado por endDate descendente.
 */
export function computeAvgVacancyDays(
  newContracts: ReadonlyArray<VacancyNewContract>,
  prevContracts: ReadonlyArray<VacancyPrevContract>,
): KpiValue | null {
  if (newContracts.length === 0) return null;

  const gaps: number[] = [];
  for (const nc of newContracts) {
    const prev = prevContracts.find(
      (pc) => pc.unitId === nc.unitId && pc.endDate.getTime() <= nc.startDate.getTime(),
    );
    if (!prev || prev.lesseeId === nc.lesseeId) continue;
    const gap = Math.floor((nc.startDate.getTime() - prev.endDate.getTime()) / MS_PER_DAY);
    if (gap >= 0 && gap < 730) gaps.push(gap);
  }

  if (gaps.length === 0) return null;

  const rounded = Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length);

  return {
    raw: rounded,
    formatted: `${rounded} días`,
    detail: `Promedio de ${gaps.length} ${plural(gaps.length, "cambio de inquilino", "cambios de inquilino")}`,
    status: rounded <= 30 ? "good" : rounded <= 90 ? "warning" : "bad",
  };
}

// ============================================================================
// KPI 3 — Ingreso mensual (cobrado)
// ============================================================================

export function sumMoney(rows: ReadonlyArray<{ amount: Money }>): Prisma.Decimal {
  return rows.reduce((sum, r) => sum.plus(dec(r.amount)), ZERO);
}

/**
 * Promedio mensual cobrado en el periodo (en vista mensual: lo cobrado en el
 * mes). Detalle: total cobrado y renta contratada vigente.
 */
export function computeMrr(
  payments: ReadonlyArray<{ amount: Money }>,
  currentContracts: ReadonlyArray<{ monthlyAmount: Money }>,
  period: KpiPeriod,
): KpiValue | null {
  const contracted = currentContracts.reduce((s, c) => s.plus(dec(c.monthlyAmount)), ZERO);
  if (payments.length === 0 && contracted.lte(ZERO)) return null;

  const total = sumMoney(payments);
  const months = monthsElapsed(period);
  const avg = total.div(months).toNumber();

  const parts: string[] = [];
  if (months > 1) parts.push(`Total ${formatMXNCompact(total.toNumber())} en ${months} meses`);
  parts.push(`contratado ${formatMXNCompact(contracted.toNumber())}/mes`);
  const detail = parts.join(" · ");

  return {
    raw: avg,
    formatted: formatMXN(avg),
    detail: detail.charAt(0).toUpperCase() + detail.slice(1),
    status: "neutral",
  };
}

// ============================================================================
// KPI 4 — Índice de cobranza
// ============================================================================

export interface CollectionRent {
  amountDue: Money;
  amountPaid: Money;
  amountWaived: Money;
  dueDate: Date;
  payments: ReadonlyArray<{ amount: Money; paymentDate: Date }>;
}

/** Monto exigible de la renta: lo debido menos lo condonado. */
function netDue(r: Pick<CollectionRent, "amountDue" | "amountWaived">): Prisma.Decimal {
  const v = dec(r.amountDue).minus(dec(r.amountWaived));
  return v.gt(ZERO) ? v : ZERO;
}

/**
 * Se pagó a tiempo si lo cobrado sin contar pagos posteriores al vencimiento
 * cubre el monto exigible. Así, los meses pagados por adelantado (que nacen
 * pagados, sin Payment) cuentan como puntuales.
 */
export function isPaidOnTime(r: CollectionRent): boolean {
  const late = r.payments
    .filter((p) => p.paymentDate.getTime() > r.dueDate.getTime())
    .reduce((s, p) => s.plus(dec(p.amount)), ZERO);
  return dec(r.amountPaid).minus(late).gte(netDue(r));
}

/**
 * Cobranza puntual (definición del cliente, confirmada por Leo el 2026-12-26):
 * rentas pagadas a tiempo ÷ rentas vencidas del periodo (conteo, no montos).
 * Detalle: % del monto vencido que ya se cobró (con topes por sobrepago).
 */
export function computeCollectionRate(rents: ReadonlyArray<CollectionRent>): KpiValue | null {
  const billable = rents.filter((r) => netDue(r).gt(ZERO));
  if (billable.length === 0) return null;

  let due = ZERO;
  let collected = ZERO;
  let onTime = 0;
  for (const r of billable) {
    const d = netDue(r);
    const paid = dec(r.amountPaid);
    due = due.plus(d);
    collected = collected.plus(paid.gt(d) ? d : paid);
    if (isPaidOnTime(r)) onTime += 1;
  }

  const rate = onTime / billable.length;
  const amountRate = collected.div(due).toNumber();

  return {
    raw: rate * 100,
    formatted: `${Math.round(rate * 100)}%`,
    detail: `${onTime} de ${billable.length} a tiempo · ${Math.round(amountRate * 100)}% del monto cobrado`,
    status: rate >= 0.9 ? "good" : rate >= 0.75 ? "warning" : "bad",
  };
}

// ============================================================================
// KPI 5 — Cartera vencida %
// ============================================================================

/** Saldo vencido (principal, sin intereses) / monto exigible de las rentas ya vencidas del periodo. */
export function computeOverdueRate(
  rents: ReadonlyArray<Pick<CollectionRent, "amountDue" | "amountPaid" | "amountWaived">>,
): KpiValue | null {
  let billed = ZERO;
  let overdue = ZERO;
  for (const r of rents) {
    const d = netDue(r);
    billed = billed.plus(d);
    const balance = d.minus(dec(r.amountPaid));
    if (balance.gt(ZERO)) overdue = overdue.plus(balance);
  }
  if (billed.lte(ZERO)) return null;

  const rate = overdue.div(billed).toNumber();

  return {
    raw: rate * 100,
    formatted: `${(rate * 100).toFixed(1)}%`,
    // El detalle dice contra qué se compara el %: lo que falta por cobrar de lo que ya debió pagarse.
    detail: `Rentas vencidas sin pagar: ${formatMXNCompact(overdue.toNumber())} de ${formatMXNCompact(billed.toNumber())}`,
    status: rate <= 0.05 ? "good" : rate <= 0.15 ? "warning" : "bad",
  };
}

// ============================================================================
// Continuidad de inquilinos (rotación y renovaciones)
// ============================================================================

export interface TenancyContract {
  id: string;
  unitId: string;
  lesseeId: string;
  status: ContractStatus;
  startDate: Date;
  endDate: Date;
}

/** Ventana en la que un contrato nuevo del mismo inquilino cuenta como renovación. */
const RENEWAL_BEFORE_DAYS = 60;
const RENEWAL_AFTER_DAYS = 45;

/** El mismo inquilino siguió en el mismo local con otro contrato que arranca cerca del fin. */
export function hasRenewal(
  contract: TenancyContract,
  all: ReadonlyArray<TenancyContract>,
  opts: { includeDrafts?: boolean } = {},
): boolean {
  const from = contract.endDate.getTime() - RENEWAL_BEFORE_DAYS * MS_PER_DAY;
  const to = contract.endDate.getTime() + RENEWAL_AFTER_DAYS * MS_PER_DAY;
  return all.some(
    (o) =>
      o.id !== contract.id &&
      o.unitId === contract.unitId &&
      o.lesseeId === contract.lesseeId &&
      o.status !== "CANCELLED" &&
      (opts.includeDrafts || o.status !== "DRAFT") &&
      o.startDate.getTime() > contract.startDate.getTime() &&
      o.startDate.getTime() >= from &&
      o.startDate.getTime() <= to,
  );
}

/** El contrato continúa uno anterior del mismo inquilino en el mismo local (es renovación). */
export function renewsPrevious(
  contract: TenancyContract,
  all: ReadonlyArray<TenancyContract>,
): boolean {
  const start = contract.startDate.getTime();
  return all.some(
    (o) =>
      o.id !== contract.id &&
      o.unitId === contract.unitId &&
      o.lesseeId === contract.lesseeId &&
      o.status !== "CANCELLED" &&
      o.status !== "DRAFT" &&
      o.startDate.getTime() < start &&
      start >= o.endDate.getTime() - RENEWAL_BEFORE_DAYS * MS_PER_DAY &&
      start <= o.endDate.getTime() + RENEWAL_AFTER_DAYS * MS_PER_DAY,
  );
}

// ============================================================================
// KPI 6 — Rotación de inquilinos
// ============================================================================

/**
 * % de inquilinos que salieron en el periodo: contratos vencidos o terminados
 * cuyo inquilino no siguió en el local (una renovación no es salida). Base:
 * pares local–inquilino con contrato en algún momento del periodo. El detalle
 * cuenta también las entradas (contratos nuevos que no son renovación), porque
 * el cliente define la rotación como "cuántos inquilinos entran/salen".
 */
export function computeTenantTurnover(
  contracts: ReadonlyArray<TenancyContract>,
  period: KpiPeriod,
): KpiValue | null {
  const inPeriod = contracts.filter(
    (c) =>
      c.status !== "DRAFT" &&
      c.status !== "CANCELLED" &&
      c.startDate.getTime() < period.cutoff.getTime() &&
      c.endDate.getTime() >= period.start.getTime(),
  );
  const base = new Set(inPeriod.map((c) => `${c.unitId}:${c.lesseeId}`)).size;
  if (base === 0) return null;

  const exits = inPeriod.filter(
    (c) =>
      (c.status === "EXPIRED" || c.status === "TERMINATED") &&
      c.endDate.getTime() >= period.start.getTime() &&
      c.endDate.getTime() < period.cutoff.getTime() &&
      !hasRenewal(c, contracts, { includeDrafts: true }),
  ).length;

  const entries = inPeriod.filter(
    (c) =>
      c.startDate.getTime() >= period.start.getTime() &&
      c.startDate.getTime() < period.cutoff.getTime() &&
      !renewsPrevious(c, contracts),
  ).length;

  const rate = exits / base;

  return {
    raw: rate * 100,
    formatted: `${Math.round(rate * 100)}%`,
    detail: `${plural(entries, "Entró", "Entraron")} ${entries} · ${plural(exits, "salió", "salieron")} ${exits} de ${base}`,
    status: rate <= 0.2 ? "good" : rate <= 0.4 ? "warning" : "bad",
  };
}

// ============================================================================
// KPI 7 — Costo de mantenimiento por m²
// ============================================================================

export function computeMaintenanceCostPerSqm(
  maintenances: ReadonlyArray<{ cost: Money | null }>,
  totalAreaM2: number,
): KpiValue | null {
  if (totalAreaM2 <= 0 || maintenances.length === 0) return null;

  const totalCost = maintenances.reduce((sum, m) => sum.plus(dec(m.cost)), ZERO);
  const perSqm = totalCost.div(totalAreaM2).toNumber();

  return {
    raw: perSqm,
    formatted: `${formatMXN(perSqm)}/m²`,
    detail: `${formatMXN(totalCost.toNumber())} total · ${Math.round(totalAreaM2)} m²`,
    status: perSqm <= 50 ? "good" : perSqm <= 150 ? "warning" : "bad",
  };
}

// ============================================================================
// KPI 8 — Rentabilidad por local (ingreso neto de cada local)
// ============================================================================

export interface AllocationUnit {
  id: string;
  propertyId: string;
  area: number | null;
  parentUnitId: string | null;
}

export interface UnitNet {
  /** Local principal; los agrupados bajo él suman aquí. */
  unitId: string;
  propertyId: string;
  memberIds: string[];
  income: Prisma.Decimal;
  directCost: Prisma.Decimal;
  sharedCost: Prisma.Decimal;
  net: Prisma.Decimal;
}

/**
 * Ingreso neto por local = lo cobrado del local − su mantenimiento − su parte
 * de los gastos comunes del inmueble (egresos del inmueble, predial y
 * mantenimiento de áreas comunes).
 *
 * Política de reparto (Leo, 2026-12-26): los gastos comunes se reparten por m²;
 * si algún local del inmueble no tiene área capturada, se reparten parejo entre
 * los locales. Los locales agrupados bajo otro suman al principal (cobros,
 * costos y área). Un inmueble sin locales no reparte sus gastos.
 */
export function allocateUnitNet(
  units: ReadonlyArray<AllocationUnit>,
  incomeByUnit: ReadonlyMap<string, Prisma.Decimal>,
  directCostByUnit: ReadonlyMap<string, Prisma.Decimal>,
  sharedCostByProperty: ReadonlyMap<string, Prisma.Decimal>,
): UnitNet[] {
  const byId = new Map(units.map((u) => [u.id, u]));
  const rootOf = (u: AllocationUnit): AllocationUnit => {
    let cur = u;
    const seen = new Set<string>();
    while (cur.parentUnitId && byId.has(cur.parentUnitId) && !seen.has(cur.id)) {
      seen.add(cur.id);
      cur = byId.get(cur.parentUnitId)!;
    }
    return cur;
  };

  interface UnitAcc {
    root: AllocationUnit;
    memberIds: string[];
    income: Prisma.Decimal;
    direct: Prisma.Decimal;
    area: number;
  }
  const acc = new Map<string, UnitAcc>();
  for (const u of units) {
    const root = rootOf(u);
    const a = acc.get(root.id) ?? { root, memberIds: [], income: ZERO, direct: ZERO, area: 0 };
    a.memberIds.push(u.id);
    a.income = a.income.plus(incomeByUnit.get(u.id) ?? ZERO);
    a.direct = a.direct.plus(directCostByUnit.get(u.id) ?? ZERO);
    a.area += u.area ?? 0;
    acc.set(root.id, a);
  }

  const byProperty = new Map<string, UnitAcc[]>();
  for (const a of acc.values()) {
    byProperty.set(a.root.propertyId, [...(byProperty.get(a.root.propertyId) ?? []), a]);
  }

  const result: UnitNet[] = [];
  for (const [propertyId, roots] of byProperty) {
    const shared = sharedCostByProperty.get(propertyId) ?? ZERO;
    const byArea = roots.every((r) => r.area > 0);
    const totalArea = roots.reduce((s, r) => s + r.area, 0);
    for (const r of roots) {
      const share = byArea ? shared.times(r.area).div(totalArea) : shared.div(roots.length);
      result.push({
        unitId: r.root.id,
        propertyId,
        memberIds: r.memberIds,
        income: r.income,
        directCost: r.direct,
        sharedCost: share,
        net: r.income.minus(r.direct).minus(share),
      });
    }
  }
  return result;
}

/**
 * Promedio mensual del ingreso neto por local (en vista mensual, el neto del
 * mes). El color sigue el margen (neto ÷ cobrado). Umbrales sin validar con el
 * cliente: ≥ 60% verde, ≥ 40% amarillo.
 */
export function computeNetIncomePerUnit(
  nets: ReadonlyArray<UnitNet>,
  period: KpiPeriod,
): KpiValue | null {
  if (nets.length === 0) return null;

  const income = nets.reduce((s, n) => s.plus(n.income), ZERO);
  const costs = nets.reduce((s, n) => s.plus(n.directCost).plus(n.sharedCost), ZERO);
  if (income.lte(ZERO) && costs.lte(ZERO)) return null;

  const net = income.minus(costs);
  const avg = net.div(nets.length).div(monthsElapsed(period)).toNumber();
  const margin = income.gt(ZERO) ? net.div(income).toNumber() : null;
  const who = nets.length === 1 ? "Neto al mes" : `Promedio de ${nets.length} locales al mes`;

  return {
    raw: avg,
    formatted: formatMXN(avg),
    detail: margin === null ? `${who} · sin cobros` : `${who} · margen ${Math.round(margin * 100)}%`,
    status: margin === null ? "bad" : margin >= 0.6 ? "good" : margin >= 0.4 ? "warning" : "bad",
  };
}

// ============================================================================
// KPI 9 — Tasa de renovación
// ============================================================================

/**
 * De los contratos que llegaron a su fin en el periodo (sin contar
 * terminaciones anticipadas), % que el mismo inquilino renovó. Los que siguen
 * pendientes de renovación sin decisión no cuentan todavía.
 */
export function computeRenewalRate(
  contracts: ReadonlyArray<TenancyContract>,
  period: KpiPeriod,
): KpiValue | null {
  const ended = contracts.filter(
    (c) =>
      (c.status === "EXPIRED" || c.status === "PENDING_RENEWAL" || c.status === "ACTIVE") &&
      c.endDate.getTime() >= period.start.getTime() &&
      c.endDate.getTime() < period.cutoff.getTime(),
  );

  let renewed = 0;
  let decided = 0;
  for (const c of ended) {
    if (hasRenewal(c, contracts)) {
      renewed += 1;
      decided += 1;
    } else if (c.status === "EXPIRED") {
      decided += 1;
    }
  }
  if (decided === 0) return null;

  const rate = renewed / decided;

  return {
    raw: rate * 100,
    formatted: `${Math.round(rate * 100)}%`,
    detail: `${renewed} de ${decided} ${plural(decided, "contrato renovado", "contratos renovados")}`,
    status: rate >= 0.8 ? "good" : rate >= 0.6 ? "warning" : "bad",
  };
}

// ============================================================================
// KPI 10 — Tiempo promedio de resolución
// ============================================================================

export function computeAvgResolutionDays(
  maintenances: ReadonlyArray<{ createdAt: Date; completedDate: Date | null }>,
): KpiValue | null {
  const days = maintenances
    .filter((m): m is typeof m & { completedDate: Date } => m.completedDate !== null)
    .map((m) =>
      Math.max(0, Math.floor((m.completedDate.getTime() - m.createdAt.getTime()) / MS_PER_DAY)),
    );

  if (days.length === 0) return null;

  const rounded = Math.round(days.reduce((a, b) => a + b, 0) / days.length);

  return {
    raw: rounded,
    formatted: `${rounded} días`,
    detail: `${days.length} ${plural(days.length, "mantenimiento completado", "mantenimientos completados")}`,
    status: rounded <= 7 ? "good" : rounded <= 30 ? "warning" : "bad",
  };
}
