"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { requireAuth } from "@/server/auth/get-session";
import { requirePermission } from "@/server/auth/permissions";
import { generateMonthlyRents } from "@/server/services/rent-generation";
import { getRentHistoryForContract, type ContractHistoryEntry } from "@/server/services/rentas-queries";

/**
 * Genera las rentas faltantes para todos los contratos activos del tenant.
 * Idempotente: si la renta del periodo ya existe, la salta.
 *
 * El parámetro `now` permite forzar la generación apuntando a un mes específico
 * (ej. desde la UI cuando el usuario está viendo un mes anterior y faltan rentas).
 */
export async function actionGenerateMissingRents(now?: string): Promise<{
  contractsProcessed: number;
  rentsCreated: number;
  rentsSkipped: number;
}> {
  const { tenantId, dbUser } = await requireAuth();
  await requirePermission(dbUser.id, "contract.update");

  const results = await generateMonthlyRents(tenantId, {
    now: now ? new Date(now) : undefined,
  });

  const summary = results.reduce(
    (acc, r) => ({
      contractsProcessed: acc.contractsProcessed + 1,
      rentsCreated: acc.rentsCreated + r.created,
      rentsSkipped: acc.rentsSkipped + r.skipped,
    }),
    { contractsProcessed: 0, rentsCreated: 0, rentsSkipped: 0 },
  );

  revalidatePath("/rentas");
  revalidatePath("/plazas", "layout");
  revalidateTag(`kpi-${tenantId}`);
  revalidatePath("/collections");
  revalidatePath("/");
  return summary;
}

export async function actionGetContractRentHistory(
  contractId: string,
): Promise<ContractHistoryEntry[]> {
  await requireAuth();
  return getRentHistoryForContract(contractId);
}
