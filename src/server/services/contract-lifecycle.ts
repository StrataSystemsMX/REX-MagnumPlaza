import type { Prisma } from "@/generated/prisma/client";
import type {
  ContractStatus,
  PropertyStatus,
  UnitStatus,
} from "@/generated/prisma/enums";
import { prisma } from "@/server/prisma/client";
import { logAudit } from "@/server/services/audit";
import type { TxClient } from "@/server/services/rent-recalc";
import { CURRENT_CONTRACT_STATUSES } from "@/shared/constants/contract-statuses";
import { formatDate } from "@/shared/format-date";

/**
 * Ciclo de vida de contratos y estado derivado de locales e inmuebles.
 *
 * Política CRT (decidida por Leo el 2026-12-06):
 *  - Al llegar su fecha fin, un contrato VENCE y su local queda libre.
 *  - Si hay una renovación en curso (borrador del mismo inquilino) o se pactó
 *    renovación automática, el contrato queda PENDIENTE DE RENOVACIÓN: el
 *    local sigue ocupado y nadie lo renueva sin confirmarlo.
 *  - Un contrato vencido se puede renovar después.
 *
 * El estado del local (Unit.status) se deriva de sus contratos para que la
 * ocupación, los KPIs y las listas no dependan de que alguien lo actualice a
 * mano. Los estados manuales (EN_REMODELACION, NO_DISPONIBLE) se respetan.
 */

type Db = typeof prisma | TxClient;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Contratos que pueden ocupar o reservar un local. */
const LIVE_STATUSES: ContractStatus[] = ["DRAFT", ...CURRENT_CONTRACT_STATUSES];

export interface LifecycleContract {
  id: string;
  unitId: string;
  lesseeId: string;
  status: ContractStatus;
  startDate: Date;
  endDate: Date;
  autoRenew: boolean;
}

const lifecycleSelect = {
  id: true,
  unitId: true,
  lesseeId: true,
  status: true,
  startDate: true,
  endDate: true,
  autoRenew: true,
} satisfies Prisma.ContractSelect;

export function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

// ============================================================================
// Reglas puras (testeables sin base de datos)
// ============================================================================

export type ExpiryDecision = "EXPIRED" | "PENDING_RENEWAL" | null;

/**
 * Qué pasa con un contrato vigente cuya fecha fin ya pasó (`endDate < today`).
 * `siblings` son los demás contratos vivos (DRAFT/ACTIVE/PENDING_RENEWAL) del
 * mismo local. Devuelve null si no hay que cambiar nada.
 */
export function decideExpiry(
  contract: LifecycleContract,
  siblings: ReadonlyArray<LifecycleContract>,
  today: Date,
): ExpiryDecision {
  if (contract.status !== "ACTIVE" && contract.status !== "PENDING_RENEWAL") return null;
  if (contract.endDate.getTime() >= today.getTime()) return null;

  const others = siblings.filter((s) => s.id !== contract.id && s.unitId === contract.unitId);

  // Ya se activó el contrato que lo sucede (renovación o nuevo inquilino).
  const activatedSuccessor = others.some(
    (s) => s.status === "ACTIVE" && s.startDate.getTime() > contract.startDate.getTime(),
  );
  if (activatedSuccessor) return "EXPIRED";

  // Ya está esperando renovación: se queda así hasta que alguien actúe.
  if (contract.status === "PENDING_RENEWAL") return null;

  const draftRenewal = others.some(
    (s) => s.status === "DRAFT" && s.lesseeId === contract.lesseeId,
  );
  if (contract.autoRenew || draftRenewal) return "PENDING_RENEWAL";

  return "EXPIRED";
}

/**
 * Estado del local según sus contratos vivos.
 *  - Con contrato vigente o en renovación → RENTADA.
 *  - Con solo un borrador → APARTADA (si estaba libre o rentada).
 *  - Sin contratos: deja de estar RENTADA; un APARTADO solo se libera cuando
 *    lo pide el caller (`releaseReservation`), porque también puede ser una
 *    reserva capturada a mano.
 *  - EN_REMODELACION y NO_DISPONIBLE se respetan salvo que haya contrato vigente.
 */
export function deriveUnitStatus(
  current: UnitStatus,
  contracts: ReadonlyArray<{ status: ContractStatus }>,
  opts: { releaseReservation?: boolean } = {},
): UnitStatus {
  if (contracts.some((c) => CURRENT_CONTRACT_STATUSES.includes(c.status))) return "RENTADA";
  if (contracts.some((c) => c.status === "DRAFT")) {
    return current === "RENTADA" || current === "DISPONIBLE" ? "APARTADA" : current;
  }
  if (current === "RENTADA") return "DISPONIBLE";
  if (current === "APARTADA" && opts.releaseReservation) return "DISPONIBLE";
  return current;
}

/** Inmueble EN_RENTA si algún local está rentado; BLOQUEADO es manual y se respeta. */
export function derivePropertyStatus(
  current: PropertyStatus,
  unitStatuses: ReadonlyArray<UnitStatus>,
): PropertyStatus {
  if (current === "BLOQUEADO") return current;
  return unitStatuses.some((s) => s === "RENTADA") ? "EN_RENTA" : "DISPONIBLE";
}

/** Dos rangos de fechas [start, end] (inclusive) se empalman. */
export function rangesOverlap(
  a: { startDate: Date; endDate: Date },
  b: { startDate: Date; endDate: Date },
): boolean {
  return (
    a.startDate.getTime() <= b.endDate.getTime() &&
    b.startDate.getTime() <= a.endDate.getTime()
  );
}

/** Días transcurridos desde la fecha fin (0 si aún no vence). */
export function daysSinceEnd(endDate: Date, now: Date = new Date()): number {
  const diff = Math.floor(
    (startOfUtcDay(now).getTime() - startOfUtcDay(endDate).getTime()) / MS_PER_DAY,
  );
  return Math.max(0, diff);
}

// ============================================================================
// Sincronización contra la base
// ============================================================================

async function syncPropertyStatus(db: Db, tenantId: string, propertyId: string): Promise<void> {
  const property = await db.property.findFirst({
    where: { id: propertyId, tenantId },
    select: { status: true, units: { where: { isActive: true }, select: { status: true } } },
  });
  if (!property) return;
  const next = derivePropertyStatus(
    property.status,
    property.units.map((u) => u.status),
  );
  if (next !== property.status) {
    await db.property.updateMany({ where: { id: propertyId, tenantId }, data: { status: next } });
  }
}

/**
 * Recalcula el estado de un local (y de su inmueble) a partir de sus
 * contratos. Llamar después de crear, activar, renovar, terminar, cancelar o
 * vencer un contrato.
 */
export async function syncUnitStatus(
  db: Db,
  tenantId: string,
  unitId: string,
  opts: { releaseReservation?: boolean } = {},
): Promise<UnitStatus | null> {
  const unit = await db.unit.findFirst({
    where: { id: unitId, tenantId },
    select: {
      status: true,
      propertyId: true,
      contracts: { where: { status: { in: LIVE_STATUSES } }, select: { status: true } },
    },
  });
  if (!unit) return null;

  const next = deriveUnitStatus(unit.status, unit.contracts, opts);
  if (next !== unit.status) {
    await db.unit.updateMany({ where: { id: unitId, tenantId }, data: { status: next } });
  }
  await syncPropertyStatus(db, tenantId, unit.propertyId);
  return next;
}

/**
 * Pasada completa del tenant: corrige locales e inmuebles cuyo estado quedó
 * desfasado de sus contratos (datos viejos, ediciones manuales). La corre el
 * cron diario después de vencer contratos.
 */
export async function syncAllUnitStatuses(
  tenantId: string,
): Promise<{ unitsUpdated: number; propertiesUpdated: number }> {
  const units = await prisma.unit.findMany({
    where: { tenantId, isActive: true },
    select: {
      id: true,
      status: true,
      contracts: { where: { status: { in: LIVE_STATUSES } }, select: { status: true } },
    },
  });

  const byTarget = new Map<UnitStatus, string[]>();
  for (const u of units) {
    const next = deriveUnitStatus(u.status, u.contracts);
    if (next === u.status) continue;
    byTarget.set(next, [...(byTarget.get(next) ?? []), u.id]);
  }
  let unitsUpdated = 0;
  for (const [status, ids] of byTarget) {
    const r = await prisma.unit.updateMany({ where: { tenantId, id: { in: ids } }, data: { status } });
    unitsUpdated += r.count;
  }

  const properties = await prisma.property.findMany({
    where: { tenantId, isActive: true },
    select: { id: true, status: true, units: { where: { isActive: true }, select: { status: true } } },
  });
  const propsByTarget = new Map<PropertyStatus, string[]>();
  for (const p of properties) {
    const next = derivePropertyStatus(p.status, p.units.map((u) => u.status));
    if (next === p.status) continue;
    propsByTarget.set(next, [...(propsByTarget.get(next) ?? []), p.id]);
  }
  let propertiesUpdated = 0;
  for (const [status, ids] of propsByTarget) {
    const r = await prisma.property.updateMany({
      where: { tenantId, id: { in: ids } },
      data: { status },
    });
    propertiesUpdated += r.count;
  }

  return { unitsUpdated, propertiesUpdated };
}

export interface ExpireContractsResult {
  expired: number;
  pendingRenewal: number;
}

/**
 * Vence los contratos cuya fecha fin ya pasó, según `decideExpiry`, y
 * sincroniza el estado de sus locales. Idempotente. Con `unitId` solo revisa
 * ese local (p.ej. justo después de activar una renovación).
 */
export async function expireEndedContracts(
  tenantId: string,
  options: { now?: Date; unitId?: string } = {},
): Promise<ExpireContractsResult> {
  const today = startOfUtcDay(options.now ?? new Date());

  const candidates = await prisma.contract.findMany({
    where: {
      tenantId,
      status: { in: CURRENT_CONTRACT_STATUSES },
      endDate: { lt: today },
      ...(options.unitId ? { unitId: options.unitId } : {}),
    },
    select: lifecycleSelect,
  });
  if (candidates.length === 0) return { expired: 0, pendingRenewal: 0 };

  const unitIds = [...new Set(candidates.map((c) => c.unitId))];
  const siblings = await prisma.contract.findMany({
    where: { tenantId, unitId: { in: unitIds }, status: { in: LIVE_STATUSES } },
    select: lifecycleSelect,
  });

  let expired = 0;
  let pendingRenewal = 0;
  const touchedUnits = new Set<string>();

  for (const c of candidates) {
    const decision = decideExpiry(c, siblings, today);
    if (!decision || decision === c.status) continue;

    await prisma.contract.updateMany({
      where: { id: c.id, tenantId },
      data: { status: decision },
    });
    await logAudit({
      tenantId,
      userId: null,
      action: "UPDATE",
      entityType: "Contract",
      entityId: c.id,
      changes: {
        transition: { from: c.status, to: decision },
        reason:
          decision === "EXPIRED"
            ? `Vencimiento automático (fin ${formatDate(c.endDate)})`
            : `Pendiente de renovación al vencer (fin ${formatDate(c.endDate)})`,
      },
    });

    if (decision === "EXPIRED") expired += 1;
    else pendingRenewal += 1;
    touchedUnits.add(c.unitId);
  }

  for (const unitId of touchedUnits) {
    await syncUnitStatus(prisma, tenantId, unitId);
  }

  return { expired, pendingRenewal };
}

/**
 * Lanza un error legible si el contrato se empalma con otro vigente del mismo
 * local. Se usa antes de activar: dos contratos vigentes a la vez duplicarían
 * los cargos de renta.
 */
export async function assertNoOverlappingContract(
  tenantId: string,
  contract: { id: string; unitId: string; startDate: Date; endDate: Date },
): Promise<void> {
  const clash = await prisma.contract.findFirst({
    where: {
      tenantId,
      unitId: contract.unitId,
      id: { not: contract.id },
      status: { in: CURRENT_CONTRACT_STATUSES },
      startDate: { lte: contract.endDate },
      endDate: { gte: contract.startDate },
    },
    select: { endDate: true, lessee: { select: { legalName: true } } },
  });
  if (clash) {
    throw new Error(
      `El local ya tiene un contrato vigente de ${clash.lessee.legalName} hasta el ` +
        `${formatDate(clash.endDate)}. Ajusta la fecha de inicio o termina ese contrato antes de activar.`,
    );
  }
}
