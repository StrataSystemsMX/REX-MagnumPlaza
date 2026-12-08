"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { requireAuth } from "@/server/auth/get-session";
import { requirePermission } from "@/server/auth/permissions";
import { prisma } from "@/server/prisma/client";
import { logAudit as logAuditCore } from "@/server/services/audit";
import {
  assertNoOverlappingContract,
  expireEndedContracts,
  syncUnitStatus,
} from "@/server/services/contract-lifecycle";
import { CURRENT_CONTRACT_STATUSES } from "@/shared/constants/contract-statuses";
import { serializeFields } from "@/shared/audit/field-types";
import {
  generateRentsForContract,
  reconcileRentsForContract,
  type ReconcileRentsResult,
} from "@/server/services/rent-generation";
import {
  createContractSchema,
  renewContractSchema,
  terminateContractSchema,
  updateContractSchema,
  type CreateContractInput,
  type RenewContractInput,
  type TerminateContractInput,
  type UpdateContractInput,
} from "@/shared/validators/contract";
import type { ContractModel } from "@/generated/prisma/models";

async function logAudit(
  tenantId: string,
  userId: string,
  action: "CREATE" | "UPDATE" | "DELETE",
  entityId: string,
  changes: Prisma.InputJsonValue | null = null,
): Promise<void> {
  await logAuditCore({ tenantId, userId, action, entityType: "Contract", entityId, changes });
}

function decimal(n: number): Prisma.Decimal {
  return new Prisma.Decimal(n.toFixed(2));
}

export async function actionCreateContract(
  input: CreateContractInput,
): Promise<ContractModel> {
  const { tenantId, dbUser } = await requireAuth();
  await requirePermission(dbUser.id, "contract.create");

  const data = createContractSchema.parse(input);

  // 1. Validar que la unit pertenece al tenant y NO tiene contrato ACTIVE.
  const unit = await prisma.unit.findFirst({
    where: { id: data.unitId, tenantId },
    select: {
      id: true,
      status: true,
      code: true,
      property: { select: { status: true, name: true } },
    },
  });
  if (!unit) {
    throw new Error("Unidad no encontrada o fuera de tu tenant.");
  }
  // El bloqueo se basa en los contratos (no solo en Unit.status, que puede
  // estar desfasado): si hay uno vigente o en renovación, hay que terminarlo
  // o renovarlo antes.
  const currentContract = await prisma.contract.findFirst({
    where: { tenantId, unitId: data.unitId, status: { in: CURRENT_CONTRACT_STATUSES } },
    select: { id: true },
  });
  if (unit.status === "RENTADA" || currentContract) {
    throw new Error(
      `La unidad ${unit.code} ya está rentada. Termina o renueva el contrato vigente antes de crear uno nuevo.`,
    );
  }
  if (unit.property.status === "BLOQUEADO") {
    throw new Error(
      `El inmueble "${unit.property.name}" está bloqueado y no puede recibir contratos.`,
    );
  }

  // 2. Validar lessee del tenant.
  const lessee = await prisma.lessee.findFirst({
    where: { id: data.lesseeId, tenantId },
    select: { id: true },
  });
  if (!lessee) {
    throw new Error("Inquilino no encontrado o fuera de tu tenant.");
  }

  // 3. Crear contrato + actualizar unit en una transacción.
  const created = await prisma.$transaction(async (tx) => {
    const contract = await tx.contract.create({
      data: {
        tenantId,
        unitId: data.unitId,
        lesseeId: data.lesseeId,
        type: data.type,
        status: "DRAFT",
        startDate: data.startDate,
        endDate: data.endDate,
        monthlyAmount: decimal(data.monthlyAmount),
        guaranteeAmount: decimal(data.guaranteeAmount),
        paymentDay: data.paymentDay,
        lateFeePercentage:
          data.lateFeePercentage !== undefined ? decimal(data.lateFeePercentage) : null,
        autoRenew: data.autoRenew,
        friendlyReminderEnabled: data.friendlyReminderEnabled,
        paidInAdvance: data.paidInAdvance,
        advancePaidUntil: data.advancePaidUntil,
        signedDate: data.signedDate,
        notes: data.notes,
      },
    });

    // Un borrador aparta el local; al activarlo pasa a RENTADA.
    await syncUnitStatus(tx, tenantId, data.unitId);

    return contract;
  });

  await logAudit(tenantId, dbUser.id, "CREATE", created.id, {
    after: {
      unitId: created.unitId,
      lesseeId: created.lesseeId,
      monthlyAmount: created.monthlyAmount.toString(),
      startDate: created.startDate.toISOString(),
      endDate: created.endDate.toISOString(),
    },
  });

  revalidatePath("/contracts");
  revalidatePath(`/properties/${unit.id}`);
  revalidatePath("/plazas", "layout");
  revalidateTag(`kpi-${tenantId}`);
  return created;
}

export interface UpdateContractResult {
  /** Resumen de la re-sincronización de rentas, si el contrato estaba ACTIVE y
   *  se tocó algún término que afecta los cargos. `null` si no aplicó. */
  reconcile: ReconcileRentsResult | null;
}

// No devolvemos el contrato crudo de Prisma: sus campos Decimal no son
// serializables hacia un Client Component (Next.js lo rechaza). El único
// consumidor solo necesita el resumen de reconciliación.
export async function actionUpdateContract(
  id: string,
  input: UpdateContractInput,
): Promise<UpdateContractResult> {
  const { tenantId, dbUser } = await requireAuth();
  await requirePermission(dbUser.id, "contract.update");

  const data = updateContractSchema.parse(input);

  // Snapshot previo para poder revertir la edición desde el historial.
  const prev = await prisma.contract.findFirst({ where: { id, tenantId } });
  if (!prev) {
    throw new Error("Contrato no encontrado o fuera de tu tenant.");
  }

  // Activar por esta vía no puede empalmarse con otro contrato vigente del
  // mismo local (duplicaría los cargos).
  if (data.status === "ACTIVE" && prev.status !== "ACTIVE") {
    await assertNoOverlappingContract(tenantId, {
      id,
      unitId: prev.unitId,
      startDate: data.startDate ?? prev.startDate,
      endDate: data.endDate ?? prev.endDate,
    });
  }

  const update: Prisma.ContractUpdateManyMutationInput = {};
  if (data.status !== undefined) update.status = data.status;
  if (data.type !== undefined) update.type = data.type;
  if (data.startDate !== undefined) update.startDate = data.startDate;
  if (data.endDate !== undefined) update.endDate = data.endDate;
  if (data.monthlyAmount !== undefined) update.monthlyAmount = decimal(data.monthlyAmount);
  if (data.guaranteeAmount !== undefined)
    update.guaranteeAmount = decimal(data.guaranteeAmount);
  if (data.paymentDay !== undefined) update.paymentDay = data.paymentDay;
  if (data.lateFeePercentage !== undefined)
    update.lateFeePercentage = decimal(data.lateFeePercentage);
  if (data.autoRenew !== undefined) update.autoRenew = data.autoRenew;
  if (data.friendlyReminderEnabled !== undefined)
    update.friendlyReminderEnabled = data.friendlyReminderEnabled;
  if (data.paidInAdvance !== undefined) update.paidInAdvance = data.paidInAdvance;
  if (data.advancePaidUntil !== undefined) update.advancePaidUntil = data.advancePaidUntil;
  if (data.signedDate !== undefined) update.signedDate = data.signedDate;
  if (data.notes !== undefined) update.notes = data.notes;

  const result = await prisma.contract.updateMany({
    where: { id, tenantId },
    data: update,
  });
  if (result.count === 0) {
    throw new Error("Contrato no encontrado o fuera de tu tenant.");
  }

  const updated = await prisma.contract.findFirstOrThrow({
    where: { id, tenantId },
    select: { status: true },
  });

  // Si el contrato ya está ACTIVE y se editó algo que afecta los cargos
  // mensuales (fechas, monto, día de cobro, pago adelantado), re-sincronizamos
  // las rentas para que el calendario de cobranza refleje los nuevos términos.
  const rentAffecting =
    data.startDate !== undefined ||
    data.endDate !== undefined ||
    data.monthlyAmount !== undefined ||
    data.paymentDay !== undefined ||
    data.paidInAdvance !== undefined ||
    data.advancePaidUntil !== undefined;

  // Transición a ACTIVE por esta vía (p.ej. DRAFT→ACTIVE desde el formulario
  // de edición): materializar el calendario de rentas igual que
  // actionActivateContract. generateRentsForContract es idempotente (unique
  // [contractId, period]), así que no duplica cargos ya existentes.
  const becameActive = prev.status !== "ACTIVE" && updated.status === "ACTIVE";

  let reconcile: ReconcileRentsResult | null = null;
  let rentsCreated = 0;
  if (becameActive) {
    rentsCreated = (await generateRentsForContract(tenantId, id)).created;
  } else if (CURRENT_CONTRACT_STATUSES.includes(updated.status) && rentAffecting) {
    reconcile = await reconcileRentsForContract(tenantId, id);
  }

  // El estado del local sigue al de sus contratos (activar → RENTADA;
  // cancelar/terminar/vencer → libre). Si se activó una renovación, el
  // contrato anterior ya vencido se cierra.
  if (prev.status !== updated.status || data.endDate !== undefined) {
    if (becameActive) {
      await expireEndedContracts(tenantId, { unitId: prev.unitId });
    }
    await syncUnitStatus(prisma, tenantId, prev.unitId, { releaseReservation: true });
  }

  await logAudit(tenantId, dbUser.id, "UPDATE", id, {
    before: serializeFields(
      prev as unknown as Record<string, unknown>,
      Object.keys(data),
    ) as Prisma.InputJsonValue,
    after: data as unknown as Prisma.InputJsonValue,
    ...(reconcile ? { reconcile: reconcile as unknown as Prisma.InputJsonValue } : {}),
    ...(becameActive
      ? { transition: { from: prev.status, to: "ACTIVE" }, rentsCreated }
      : {}),
  });

  revalidatePath("/contracts");
  revalidatePath(`/contracts/${id}`);
  revalidatePath("/collections");
  revalidatePath("/plazas", "layout");
  revalidateTag(`kpi-${tenantId}`);
  return { reconcile };
}

export async function actionActivateContract(id: string): Promise<{
  contract: ContractModel;
  rentsCreated: number;
}> {
  const { tenantId, dbUser } = await requireAuth();
  await requirePermission(dbUser.id, "contract.update");

  const current = await prisma.contract.findFirst({
    where: { id, tenantId },
    select: { id: true, status: true, unitId: true, startDate: true, endDate: true },
  });
  if (!current) throw new Error("Contrato no encontrado o fuera de tu tenant.");
  if (current.status !== "DRAFT") {
    throw new Error(
      `Solo se puede activar un contrato en borrador. Estado actual: ${current.status}.`,
    );
  }
  await assertNoOverlappingContract(tenantId, current);

  await prisma.contract.updateMany({
    where: { id, tenantId },
    data: { status: "ACTIVE" },
  });

  const result = await generateRentsForContract(tenantId, id);

  // Si es una renovación, el contrato anterior ya vencido se cierra; el local
  // queda RENTADA.
  await expireEndedContracts(tenantId, { unitId: current.unitId });
  await syncUnitStatus(prisma, tenantId, current.unitId);

  const updated = await prisma.contract.findFirstOrThrow({
    where: { id, tenantId },
  });

  await logAudit(tenantId, dbUser.id, "UPDATE", id, {
    transition: { from: "DRAFT", to: "ACTIVE" },
    rentsCreated: result.created,
  });

  revalidatePath("/contracts");
  revalidatePath(`/contracts/${id}`);
  revalidatePath("/plazas", "layout");
  revalidateTag(`kpi-${tenantId}`);
  return { contract: updated, rentsCreated: result.created };
}

export async function actionTerminateContract(
  id: string,
  input: TerminateContractInput,
): Promise<ContractModel> {
  const { tenantId, dbUser } = await requireAuth();
  await requirePermission(dbUser.id, "contract.update");

  const data = terminateContractSchema.parse(input);

  const contract = await prisma.contract.findFirst({
    where: { id, tenantId },
    select: { id: true, unitId: true, status: true, notes: true, endDate: true },
  });
  if (!contract) throw new Error("Contrato no encontrado o fuera de tu tenant.");
  if (contract.status === "TERMINATED" || contract.status === "CANCELLED") {
    throw new Error("Este contrato ya está terminado o cancelado.");
  }

  const noteSuffix = `\n[Terminado ${data.terminationDate.toISOString().slice(0, 10)}] ${data.reason}`;
  const updatedNotes = (contract.notes ?? "") + noteSuffix;

  // Terminar no puede alargar el contrato: si la fecha de terminación cae
  // después del fin pactado (contrato pendiente de renovación que nunca se
  // renovó), se conserva el fin original.
  const endDate =
    contract.endDate && data.terminationDate.getTime() > contract.endDate.getTime()
      ? contract.endDate
      : data.terminationDate;

  // Cambiar estado del contrato y liberar la unidad. NO se borran rents.
  await prisma.$transaction(async (tx) => {
    await tx.contract.updateMany({
      where: { id, tenantId },
      data: {
        status: "TERMINATED",
        endDate,
        notes: updatedNotes,
      },
    });
    await syncUnitStatus(tx, tenantId, contract.unitId, { releaseReservation: true });
  });

  const updated = await prisma.contract.findFirstOrThrow({
    where: { id, tenantId },
  });

  await logAudit(tenantId, dbUser.id, "UPDATE", id, {
    transition: { from: contract.status, to: "TERMINATED" },
    terminationDate: data.terminationDate.toISOString(),
    reason: data.reason,
    unitReleased: contract.unitId,
  });

  revalidatePath("/contracts");
  revalidatePath(`/contracts/${id}`);
  revalidatePath("/plazas", "layout");
  revalidateTag(`kpi-${tenantId}`);
  return updated;
}

export async function actionRenewContract(
  id: string,
  input: RenewContractInput,
): Promise<ContractModel> {
  const { tenantId, dbUser } = await requireAuth();
  await requirePermission(dbUser.id, "contract.create");

  const data = renewContractSchema.parse(input);

  const parent = await prisma.contract.findFirst({
    where: { id, tenantId },
  });
  if (!parent) throw new Error("Contrato no encontrado o fuera de tu tenant.");

  // Se renueva un contrato vigente, pendiente de renovación o ya vencido
  // (política CRT 2026-12-06: un vencido también se puede renovar).
  const renewable: ContractModel["status"][] = ["ACTIVE", "PENDING_RENEWAL", "EXPIRED"];
  if (!renewable.includes(parent.status)) {
    throw new Error("Solo se pueden renovar contratos vigentes, pendientes de renovación o vencidos.");
  }
  if (parent.status === "EXPIRED") {
    // Si el local ya se rentó a alguien más, no hay nada que renovar.
    const taken = await prisma.contract.findFirst({
      where: {
        tenantId,
        unitId: parent.unitId,
        id: { not: parent.id },
        status: { in: CURRENT_CONTRACT_STATUSES },
      },
      select: { lessee: { select: { legalName: true } } },
    });
    if (taken) {
      throw new Error(
        `El local ya tiene un contrato vigente con ${taken.lessee.legalName}; no se puede renovar este contrato vencido.`,
      );
    }
  }

  // El hijo arranca en la fecha de inicio indicada (editable después si la firma
  // se retrasa). El validador ya garantiza newEndDate > newStartDate.
  const childStart = data.newStartDate;

  const child = await prisma.contract.create({
    data: {
      tenantId,
      unitId: parent.unitId,
      lesseeId: parent.lesseeId,
      type: parent.type,
      status: "DRAFT",
      startDate: childStart,
      endDate: data.newEndDate,
      monthlyAmount: decimal(data.newAmount),
      guaranteeAmount: parent.guaranteeAmount,
      paymentDay: parent.paymentDay,
      lateFeePercentage: parent.lateFeePercentage,
      autoRenew: parent.autoRenew,
      friendlyReminderEnabled: parent.friendlyReminderEnabled,
      paymentMethodNote: parent.paymentMethodNote,
      bankAccount: parent.bankAccount,
      notes: `Renovación de ${id}.`,
    },
  });

  // Un contrato vigente queda pendiente de renovación (alerta visual); uno ya
  // vencido conserva su estado. El local queda rentado o apartado.
  if (parent.status === "ACTIVE") {
    await prisma.contract.updateMany({
      where: { id, tenantId },
      data: { status: "PENDING_RENEWAL" },
    });
  }
  await syncUnitStatus(prisma, tenantId, parent.unitId);

  await logAudit(tenantId, dbUser.id, "CREATE", child.id, {
    renewedFrom: id,
    newEndDate: data.newEndDate.toISOString(),
    newAmount: data.newAmount,
  });

  revalidatePath("/contracts");
  revalidatePath(`/contracts/${id}`);
  revalidatePath("/plazas", "layout");
  revalidateTag(`kpi-${tenantId}`);
  return child;
}
