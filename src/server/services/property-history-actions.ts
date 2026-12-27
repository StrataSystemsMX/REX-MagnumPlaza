"use server";

import { z } from "zod";
import { requireAuth } from "@/server/auth/get-session";
import { canAccessAudit } from "@/server/auth/permissions";
import { prisma } from "@/server/prisma/client";
import type { AuditLogEntry } from "@/server/services/audit";
import type { Prisma } from "@/generated/prisma/client";

const HISTORY_LIMIT = 100;
const propertyIdSchema = z.string().min(1);

/**
 * Historial de cambios de un inmueble: el inmueble, sus locales, contratos,
 * cargos, pagos, egresos, mantenimientos, prediales, fianzas, obras,
 * documentos, ligas de promotor, presupuesto e inquilinos. Mismo permiso que
 * el Historial global (MASTER/ADMIN). Se pide al abrir la pestaña.
 */
export async function actionGetPropertyHistory(propertyIdInput: string): Promise<AuditLogEntry[]> {
  const { tenantId, dbUser } = await requireAuth();
  if (!(await canAccessAudit(dbUser.id))) {
    throw new Error("No tienes permiso para ver el historial.");
  }
  const propertyId = propertyIdSchema.parse(propertyIdInput);

  await prisma.property.findFirstOrThrow({
    where: { id: propertyId, tenantId },
    select: { id: true },
  });

  const inProperty = { unit: { propertyId } };
  const [
    units,
    contracts,
    rents,
    payments,
    expenses,
    maintenances,
    cadastral,
    guarantees,
    projects,
    investmentPayments,
    documents,
    links,
    budgetLines,
  ] = await Promise.all([
    prisma.unit.findMany({ where: { tenantId, propertyId }, select: { id: true } }),
    prisma.contract.findMany({
      where: { tenantId, ...inProperty },
      select: { id: true, lesseeId: true },
    }),
    prisma.rent.findMany({ where: { tenantId, contract: inProperty }, select: { id: true } }),
    prisma.payment.findMany({
      where: { tenantId, rent: { contract: inProperty } },
      select: { id: true },
    }),
    prisma.expense.findMany({ where: { tenantId, propertyId }, select: { id: true } }),
    prisma.maintenance.findMany({ where: { tenantId, propertyId }, select: { id: true } }),
    prisma.cadastralPayment.findMany({ where: { tenantId, propertyId }, select: { id: true } }),
    prisma.guarantee.findMany({ where: { tenantId, contract: inProperty }, select: { id: true } }),
    prisma.investmentProject.findMany({ where: { tenantId, propertyId }, select: { id: true } }),
    prisma.investmentPayment.findMany({
      where: { tenantId, project: { propertyId } },
      select: { id: true },
    }),
    prisma.document.findMany({
      where: {
        tenantId,
        OR: [
          { propertyId },
          { unit: { propertyId } },
          { contract: inProperty },
          { cadastralPayment: { propertyId } },
          { maintenance: { propertyId } },
          { expense: { propertyId } },
        ],
      },
      select: { id: true },
    }),
    prisma.promoterLink.findMany({ where: { tenantId, ...inProperty }, select: { id: true } }),
    prisma.budgetLine.findMany({
      where: { propertyId, budget: { tenantId } },
      select: { id: true },
    }),
  ]);

  const ids = (rows: ReadonlyArray<{ id: string }>) => rows.map((r) => r.id);
  const byType: Array<[string, string[]]> = [
    ["Property", [propertyId]],
    ["Unit", ids(units)],
    ["Contract", ids(contracts)],
    ["Rent", ids(rents)],
    ["Payment", ids(payments)],
    ["Expense", ids(expenses)],
    ["Maintenance", ids(maintenances)],
    ["CadastralPayment", ids(cadastral)],
    ["Guarantee", ids(guarantees)],
    ["InvestmentProject", ids(projects)],
    ["InvestmentPayment", ids(investmentPayments)],
    ["Document", ids(documents)],
    ["PromoterLink", ids(links)],
    ["BudgetLine", ids(budgetLines)],
    ["Lessee", Array.from(new Set(contracts.map((c) => c.lesseeId)))],
  ];

  const or: Prisma.AuditLogWhereInput[] = byType
    .filter(([, list]) => list.length > 0)
    .map(([entityType, list]) => ({ entityType, entityId: { in: list } }));
  // Lo que ya se borró físicamente no aparece en las listas de arriba; los
  // servicios que guardan `propertyId` en el log lo siguen ligando aquí.
  or.push({ changes: { path: ["propertyId"], equals: propertyId } });

  const logs = await prisma.auditLog.findMany({
    where: { tenantId, OR: or },
    orderBy: { createdAt: "desc" },
    take: HISTORY_LIMIT,
  });

  // Manual user join (same reason as getAuditLog: avoid `IN (NULL)` queries).
  const userIds = Array.from(new Set(logs.map((l) => l.userId).filter((id): id is string => !!id)));
  const users = userIds.length
    ? await prisma.user.findMany({
        where: { tenantId, id: { in: userIds } },
        select: { id: true, name: true, email: true },
      })
    : [];
  const userMap = new Map(users.map((u) => [u.id, u]));

  return logs.map((l) => ({
    id: l.id,
    action: l.action,
    entityType: l.entityType,
    entityId: l.entityId,
    changes: l.changes,
    createdAt: l.createdAt,
    userId: l.userId,
    user: l.userId ? (userMap.get(l.userId) ?? null) : null,
  }));
}
