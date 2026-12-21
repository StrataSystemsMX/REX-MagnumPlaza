import type { ContractStatus } from "@/generated/prisma/enums";

/**
 * Contratos que hoy ocupan su local: vigentes o en proceso de renovación.
 * Un contrato PENDING_RENEWAL sigue siendo "el contrato del local" (el
 * inquilino no se ha ido) aunque su fecha fin ya haya pasado.
 *
 * Vive en `shared/constants` para poder importarse desde Client Components.
 */
export const CURRENT_CONTRACT_STATUSES: ContractStatus[] = ["ACTIVE", "PENDING_RENEWAL"];

/**
 * Contratos que llegaron a firmarse (todo menos borrador y cancelado). Base
 * para historial, ocupación histórica, rotación y renovaciones.
 */
export const SIGNED_CONTRACT_STATUSES: ContractStatus[] = [
  "ACTIVE",
  "PENDING_RENEWAL",
  "EXPIRED",
  "TERMINATED",
];
