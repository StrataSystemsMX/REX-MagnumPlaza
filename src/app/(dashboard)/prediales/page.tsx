import { redirect } from "next/navigation";

// El predial se ve dentro de cada inmueble (2026-12-30). Se conserva la ruta
// para ligas guardadas: con `propertyId` abre el predial de ese inmueble.
export default async function PredialesPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string; propertyId?: string }>;
}) {
  const { year, propertyId } = await searchParams;
  if (!propertyId) redirect("/plazas");
  const qs = new URLSearchParams({ tab: "predial" });
  if (year) qs.set("year", year);
  redirect(`/plazas/${encodeURIComponent(propertyId)}?${qs.toString()}`);
}
