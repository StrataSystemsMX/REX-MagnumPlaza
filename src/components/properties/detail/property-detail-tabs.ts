// Shared by the server page (validates ?tab=) and the client view: must not
// live in a "use client" module or the server would only get a reference.
export const PROPERTY_DETAIL_TABS = [
  { value: "resumen", label: "Resumen" },
  { value: "locales", label: "Locales" },
  { value: "contratos", label: "Contratos" },
  { value: "cobranza", label: "Cobranza y pagos" },
  { value: "predial", label: "Predial" },
  { value: "egresos", label: "Egresos" },
  { value: "mantenimiento", label: "Mantenimiento" },
  { value: "seguro", label: "Seguro y documentos" },
] as const;

export type PropertyDetailTab = (typeof PROPERTY_DETAIL_TABS)[number]["value"];

export function parsePropertyDetailTab(value: string | undefined): PropertyDetailTab {
  const match = PROPERTY_DETAIL_TABS.find((t) => t.value === value);
  return match ? match.value : "resumen";
}
