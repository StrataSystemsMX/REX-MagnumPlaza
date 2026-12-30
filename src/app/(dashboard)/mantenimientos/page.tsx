import { redirect } from "next/navigation";
import { MobileMaintenances } from "@/components/mobile/MobileMaintenances";
import { getIsMobileView } from "@/server/mobile/viewport";
import { requireAuth } from "@/server/auth/get-session";
import { requireInternalRole } from "@/server/auth/permissions";
import { getMaintenances } from "@/server/services/maintenances-queries";

// En escritorio el mantenimiento se ve dentro de cada inmueble (2026-12-30).
// Rex móvil conserva su propia vista (se entra desde "Más" y el dashboard móvil).
export default async function MantenimientosPage() {
  const { dbUser } = await requireAuth();
  await requireInternalRole(dbUser.id);
  if (await getIsMobileView()) {
    return <MobileMaintenances maintenances={await getMaintenances()} />;
  }
  redirect("/plazas");
}
