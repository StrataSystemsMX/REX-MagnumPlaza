// Shared by the server page (validates ?tab=) and the client view: must not
// live in a "use client" module or the server would only get a reference.
export const PROPERTY_DETAIL_TABS = [
  { value: "resumen", label: "Resumen" },
  { value: "locales", label: "Locales" },
  { value: "inquilinos", label: "Inquilinos" },
  { value: "contratos", label: "Contratos" },
  { value: "fianzas", label: "Fianzas y depósitos" },
  { value: "comercializacion", label: "Comercialización" },
  { value: "mantenimiento", label: "Mantenimiento" },
  { value: "cobranza", label: "Cobranza y pagos" },
  { value: "avisos", label: "Avisos" },
  { value: "predial", label: "Predial" },
  { value: "egresos", label: "Egresos" },
  { value: "obras", label: "Obras e inversiones" },
  { value: "presupuesto", label: "Presupuesto vs real" },
  { value: "seguro", label: "Seguro y documentos" },
  { value: "historial", label: "Historial de cambios" },
] as const;

export type PropertyDetailTab = (typeof PROPERTY_DETAIL_TABS)[number]["value"];

/** Agrupación del menú lateral de la ficha. */
export const PROPERTY_DETAIL_GROUPS: ReadonlyArray<{
  label: string | null;
  tabs: ReadonlyArray<PropertyDetailTab>;
}> = [
  { label: null, tabs: ["resumen"] },
  {
    label: "Operación",
    tabs: ["locales", "inquilinos", "contratos", "fianzas", "comercializacion", "mantenimiento"],
  },
  { label: "Finanzas", tabs: ["cobranza", "avisos", "predial", "egresos", "obras", "presupuesto"] },
  { label: "Archivo", tabs: ["seguro", "historial"] },
];

export function propertyDetailTabLabel(tab: PropertyDetailTab): string {
  return PROPERTY_DETAIL_TABS.find((t) => t.value === tab)?.label ?? tab;
}

/**
 * Secciones que no aplican a este inmueble. Predial solo existe en los
 * inmuebles que lo pagan: con clave catastral o algún predial registrado
 * (decisión de Leo, 2026-12-30).
 */
export function hiddenPropertyDetailTabs(opts: {
  canSeeHistory: boolean;
  hasPredial: boolean;
}): PropertyDetailTab[] {
  const hidden: PropertyDetailTab[] = [];
  if (!opts.hasPredial) hidden.push("predial");
  if (!opts.canSeeHistory) hidden.push("historial");
  return hidden;
}

export function parsePropertyDetailTab(
  value: string | undefined,
  opts: { canSeeHistory: boolean; hasPredial: boolean } = {
    canSeeHistory: true,
    hasPredial: true,
  },
): PropertyDetailTab {
  const match = PROPERTY_DETAIL_TABS.find((t) => t.value === value);
  if (!match) return "resumen";
  if (hiddenPropertyDetailTabs(opts).includes(match.value)) return "resumen";
  return match.value;
}
