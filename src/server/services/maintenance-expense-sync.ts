import { Prisma } from "@/generated/prisma/client";
import type { MaintenanceResponsibility, MaintenanceStatus } from "@/generated/prisma/enums";
import { prisma } from "@/server/prisma/client";
import { logAudit } from "@/server/services/audit";

/**
 * Un mantenimiento con costo se refleja como egreso de la razón social que
 * administra el inmueble (categoría MANTENIMIENTO_PLAZAS), enlazado con el
 * marcador `[maintenance:<id>]` en `notes`. Esta función mantiene ese egreso al
 * día cuando el mantenimiento se crea o se edita (costo, inmueble, estado).
 *
 * Antes solo se creaba al dar de alta el mantenimiento con costo: si el costo
 * se capturaba después, nunca llegaba a Egresos.
 */

export const maintenanceExpenseMarker = (maintenanceId: string) => `[maintenance:${maintenanceId}]`;

/** El egreso existe solo si hay costo, lo paga el dueño (o se comparte) y no se canceló. */
export function shouldHaveMaintenanceExpense(m: {
  cost: Prisma.Decimal | number | string | null;
  responsibility: MaintenanceResponsibility;
  status: MaintenanceStatus;
}): boolean {
  if (m.cost === null) return false;
  if (m.responsibility === "LESSEE") return false;
  if (m.status === "CANCELLED") return false;
  return new Prisma.Decimal(m.cost).gt(0);
}

export type MaintenanceExpenseSyncResult = "created" | "updated" | "removed" | "unchanged";

export async function syncMaintenanceExpense(
  tenantId: string,
  maintenanceId: string,
  userId: string | null,
): Promise<MaintenanceExpenseSyncResult> {
  const m = await prisma.maintenance.findFirst({
    where: { id: maintenanceId, tenantId },
    select: {
      id: true,
      title: true,
      cost: true,
      vendor: true,
      status: true,
      responsibility: true,
      scheduledDate: true,
      createdAt: true,
      propertyId: true,
      unitId: true,
    },
  });
  if (!m) return "unchanged";

  // Inmueble y local se leen filtrados por tenant (no por relación anidada)
  // para que un unitId ajeno nunca filtre datos de otro tenant.
  const [property, unit] = await Promise.all([
    prisma.property.findFirst({
      where: { id: m.propertyId, tenantId },
      select: { name: true, managerEntityId: true },
    }),
    m.unitId
      ? prisma.unit.findFirst({
          where: { id: m.unitId, tenantId, propertyId: m.propertyId },
          select: { code: true },
        })
      : Promise.resolve(null),
  ]);
  if (!property) return "unchanged";

  const marker = maintenanceExpenseMarker(m.id);
  const linked = await prisma.expense.findFirst({
    where: { tenantId, notes: { contains: marker } },
    select: { id: true, isPaid: true },
  });

  if (!shouldHaveMaintenanceExpense(m)) {
    // Un egreso ya pagado es historial: no se toca. Uno pendiente se retira.
    if (!linked || linked.isPaid) return "unchanged";
    await prisma.expense.deleteMany({ where: { id: linked.id, tenantId } });
    await logAudit({
      tenantId,
      userId,
      action: "DELETE",
      entityType: "Expense",
      entityId: linked.id,
      changes: { reason: "Mantenimiento sin costo a cargo del dueño o cancelado", maintenanceId: m.id },
    });
    return "removed";
  }

  const locator = unit?.code ? `${property.name} ${unit.code}` : property.name;
  const data = {
    legalEntityId: property.managerEntityId,
    propertyId: m.propertyId,
    amount: new Prisma.Decimal(m.cost ?? 0),
    description: `Mantenimiento: ${m.title} — ${locator}`.slice(0, 200),
    vendor: m.vendor,
  };

  if (linked) {
    await prisma.expense.updateMany({ where: { id: linked.id, tenantId }, data });
    return "updated";
  }

  const category = await prisma.expenseCategory.findFirst({
    where: { tenantId, code: "MANTENIMIENTO_PLAZAS" },
    select: { id: true },
  });
  if (!category) return "unchanged";

  const created = await prisma.expense.create({
    data: {
      tenantId,
      categoryId: category.id,
      ...data,
      expenseDate: m.scheduledDate ?? m.createdAt,
      isPaid: false,
      notes: `Generado desde mantenimiento ${marker}`,
    },
    select: { id: true },
  });
  await logAudit({
    tenantId,
    userId,
    action: "CREATE",
    entityType: "Expense",
    entityId: created.id,
    changes: { maintenanceId: m.id, amount: data.amount.toString() },
  });
  return "created";
}
