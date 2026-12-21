"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { requireAuth } from "@/server/auth/get-session";
import { requirePermission } from "@/server/auth/permissions";
import { prisma } from "@/server/prisma/client";
import { logAudit as logAuditCore } from "@/server/services/audit";
import { syncMaintenanceExpense } from "@/server/services/maintenance-expense-sync";
import {
  createMaintenanceSchema,
  updateMaintenanceSchema,
  updateMaintenanceStatusSchema,
  type CreateMaintenanceInput,
  type UpdateMaintenanceInput,
  type UpdateMaintenanceStatusInput,
} from "@/shared/validators/maintenance";

async function logAudit(
  tenantId: string,
  userId: string,
  action: "CREATE" | "UPDATE",
  entityId: string,
  changes: Prisma.InputJsonValue | null = null,
) {
  await logAuditCore({ tenantId, userId, action, entityType: "Maintenance", entityId, changes });
}

/** El local debe ser del mismo tenant e inmueble que el mantenimiento. */
async function assertUnitInProperty(
  tenantId: string,
  propertyId: string,
  unitId: string | null | undefined,
): Promise<void> {
  if (!unitId) return;
  const unit = await prisma.unit.findFirst({
    where: { id: unitId, tenantId, propertyId },
    select: { id: true },
  });
  if (!unit) throw new Error("El local no pertenece a este inmueble.");
}

export async function actionCreateMaintenance(input: CreateMaintenanceInput) {
  const { tenantId, dbUser } = await requireAuth();
  await requirePermission(dbUser.id, "maintenance.create");

  const data = createMaintenanceSchema.parse(input);

  // Valida que el inmueble (y el local, si viene) pertenezcan al tenant.
  await prisma.property.findFirstOrThrow({
    where: { id: data.propertyId, tenantId },
    select: { id: true },
  });
  await assertUnitInProperty(tenantId, data.propertyId, data.unitId);

  const maintenance = await prisma.maintenance.create({
    data: {
      tenantId,
      propertyId: data.propertyId,
      unitId: data.unitId ?? null,
      title: data.title,
      description: data.description ?? null,
      type: data.type,
      responsibility: data.responsibility,
      status: "PLANNED",
      scheduledDate: data.scheduledDate ?? null,
      vendor: data.vendor ?? null,
      cost: data.cost !== undefined ? new Prisma.Decimal(data.cost) : null,
      isRecurring: data.isRecurring,
      notes: data.notes ?? null,
    },
  });

  // Refleja el mantenimiento como egreso de la razón social que administra el
  // inmueble (solo si tiene costo a cargo del dueño). Ver maintenance-expense-sync.
  await syncMaintenanceExpense(tenantId, maintenance.id, dbUser.id);

  await logAudit(tenantId, dbUser.id, "CREATE", maintenance.id, {
    title: data.title,
    type: data.type,
    propertyId: data.propertyId,
  });

  revalidatePath("/mantenimientos");
  revalidatePath("/egresos");
  revalidatePath("/plazas", "layout");
  revalidateTag(`kpi-${tenantId}`);
  return maintenance;
}

export async function actionUpdateMaintenance(input: UpdateMaintenanceInput) {
  const { tenantId, dbUser } = await requireAuth();
  await requirePermission(dbUser.id, "maintenance.update");

  const data = updateMaintenanceSchema.parse(input);

  const existing = await prisma.maintenance.findFirstOrThrow({
    where: { id: data.maintenanceId, tenantId },
    select: { id: true, status: true, completedDate: true },
  });

  await prisma.property.findFirstOrThrow({
    where: { id: data.propertyId, tenantId },
    select: { id: true },
  });
  await assertUnitInProperty(tenantId, data.propertyId, data.unitId);

  // Si se pasa a COMPLETED y no tenía fecha, ponemos hoy. Si se cambia a un
  // estado distinto de COMPLETED, limpiamos la fecha.
  const completedDate =
    data.status === "COMPLETED"
      ? existing.completedDate ?? new Date()
      : null;

  const updated = await prisma.maintenance.update({
    where: { id: existing.id, tenantId },
    data: {
      propertyId: data.propertyId,
      unitId: data.unitId ?? null,
      title: data.title,
      description: data.description ?? null,
      type: data.type,
      responsibility: data.responsibility,
      status: data.status,
      completedDate,
      scheduledDate: data.scheduledDate ?? null,
      vendor: data.vendor ?? null,
      cost: data.cost !== undefined ? new Prisma.Decimal(data.cost) : null,
      notes: data.notes ?? null,
    },
  });

  await logAudit(tenantId, dbUser.id, "UPDATE", existing.id, {
    title: data.title,
    type: data.type,
    propertyId: data.propertyId,
    previousStatus: existing.status,
    newStatus: data.status,
  });

  // Costo, inmueble o estado pudieron cambiar: mantener el egreso ligado al día.
  await syncMaintenanceExpense(tenantId, existing.id, dbUser.id);

  revalidatePath("/mantenimientos");
  revalidatePath("/egresos");
  revalidatePath("/plazas", "layout");
  revalidateTag(`kpi-${tenantId}`);
  return updated;
}

export async function actionUpdateMaintenanceStatus(input: UpdateMaintenanceStatusInput) {
  const { tenantId, dbUser } = await requireAuth();
  await requirePermission(dbUser.id, "maintenance.update");

  const data = updateMaintenanceStatusSchema.parse(input);

  const existing = await prisma.maintenance.findFirstOrThrow({
    where: { id: data.maintenanceId, tenantId },
    select: { id: true, status: true },
  });

  const updated = await prisma.maintenance.update({
    where: { id: data.maintenanceId, tenantId },
    data: {
      status: data.status,
      ...(data.status === "COMPLETED"
        ? { completedDate: data.completedDate ?? new Date() }
        : {}),
      ...(data.cost !== undefined ? { cost: new Prisma.Decimal(data.cost) } : {}),
      ...(data.notes ? { notes: data.notes } : {}),
    },
  });

  await logAudit(tenantId, dbUser.id, "UPDATE", existing.id, {
    previousStatus: existing.status,
    newStatus: data.status,
  });

  // Costo, inmueble o estado pudieron cambiar: mantener el egreso ligado al día.
  await syncMaintenanceExpense(tenantId, existing.id, dbUser.id);

  revalidatePath("/mantenimientos");
  revalidatePath("/egresos");
  revalidatePath("/plazas", "layout");
  revalidateTag(`kpi-${tenantId}`);
  return updated;
}
