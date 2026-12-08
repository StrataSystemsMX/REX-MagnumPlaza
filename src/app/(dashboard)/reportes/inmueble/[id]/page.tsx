import { redirect } from "next/navigation";

/**
 * El reporte por inmueble se integró a la ficha completa del inmueble
 * (/plazas/[id]: resumen con KPIs, flujo por mes, locales, contratos,
 * cobranza, predial, egresos, mantenimiento y seguro; PDF incluido).
 * Se conserva esta ruta para no romper enlaces guardados.
 */
export default async function PropertyReportRedirect({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ year?: string; from?: string }>;
}) {
  const [{ id }, { year, from }] = await Promise.all([params, searchParams]);
  const qs = new URLSearchParams();
  if (year && /^\d{4}$/.test(year)) qs.set("year", year);
  if (from) qs.set("from", from);
  const query = qs.toString();
  redirect(`/plazas/${id}${query ? `?${query}` : ""}`);
}
