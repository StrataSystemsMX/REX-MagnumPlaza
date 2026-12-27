import { redirect } from "next/navigation";

// Prediales ahora es una pestaña de Propiedades. Se conserva la ruta para
// ligas guardadas y se respetan los filtros (año, inmueble).
export default async function PredialesPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string; propertyId?: string }>;
}) {
  const { year, propertyId } = await searchParams;
  const qs = new URLSearchParams({ tab: "prediales" });
  if (year) qs.set("year", year);
  if (propertyId) qs.set("propertyId", propertyId);
  redirect(`/plazas?${qs.toString()}`);
}
