import { redirect } from "next/navigation";
import { MobileMaintenances } from "@/components/mobile/MobileMaintenances";
import { getIsMobileView } from "@/server/mobile/viewport";
import { requireAuth } from "@/server/auth/get-session";
import { requireInternalRole } from "@/server/auth/permissions";
import { getMaintenances } from "@/server/services/maintenances-queries";

// En escritorio, Mantenimientos es una pestaña de Propiedades. Rex móvil
// conserva su propia vista (se entra desde "Más" y el dashboard móvil).
export default async function MantenimientosPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  const { dbUser } = await requireAuth();
  await requireInternalRole(dbUser.id);
  if (await getIsMobileView()) {
    return <MobileMaintenances maintenances={await getMaintenances()} />;
  }
  const { year } = await searchParams;
  const qs = new URLSearchParams({ tab: "mantenimientos" });
  if (year) qs.set("year", year);
  redirect(`/plazas?${qs.toString()}`);
}
