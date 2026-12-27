import { redirect } from "next/navigation";

// Fianzas ahora es una pestaña de Propiedades. Se conserva la ruta para ligas
// guardadas y se respeta el año.
export default async function FianzasPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  const { year } = await searchParams;
  const qs = new URLSearchParams({ tab: "fianzas" });
  if (year) qs.set("year", year);
  redirect(`/plazas?${qs.toString()}`);
}
