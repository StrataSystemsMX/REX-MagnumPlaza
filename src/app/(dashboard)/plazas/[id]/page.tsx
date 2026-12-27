import { notFound, redirect } from "next/navigation";
import { MobilePlazaDetail } from "@/components/mobile/MobileProperties";
import { PropertyDetailView } from "@/components/properties/detail/PropertyDetailView";
import { parsePropertyDetailTab } from "@/components/properties/detail/property-detail-tabs";
import { KpiGrid } from "@/components/reports/KpiGrid";
import { currentPeriodStart } from "@/shared/mobile/format";
import { backTarget } from "@/shared/mobile/nav";
import { getIsMobileView } from "@/server/mobile/viewport";
import { requireAuth } from "@/server/auth/get-session";
import {
  canAccessAudit,
  canExportFinancials,
  getUserRoleCodes,
  hasPermission,
} from "@/server/auth/permissions";
import {
  getCadastralPayments,
  getPropertiesForCadastralForm,
} from "@/server/services/cadastral-queries";
import {
  getExpenseCategories,
  getExpenses,
  getPropertiesForExpenseForm,
} from "@/server/services/expenses-queries";
import { getKpiSet } from "@/server/services/kpi-queries";
import {
  getMaintenances,
  getPropertiesForMaintenanceForm,
} from "@/server/services/maintenances-queries";
import { getMonthlyCollectionsByProperty } from "@/server/services/payments-queries";
import { getLegalEntities } from "@/server/services/properties-queries";
import { getPropertyDetail, getPropertyYears } from "@/server/services/property-detail-queries";
import { getPropertyExtras } from "@/server/services/property-extras-queries";

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string; year?: string; tab?: string }>;
}

/**
 * Detalle de un inmueble (plaza o inmueble individual): todo lo que tiene que
 * ver con él en una sola página — locales, inquilinos, contratos, fianzas,
 * comercialización, mantenimiento, cobranza, avisos, predial, egresos, obras,
 * presupuesto, seguro, documentos e historial — con las acciones de cada
 * módulo. En Rex móvil se conserva la vista compacta de cobranza.
 */
export default async function PropertyDetailPage({ params, searchParams }: PageProps) {
  const [{ id }, { from, year: yearParam, tab }] = await Promise.all([params, searchParams]);

  if (await getIsMobileView()) {
    const monthly = await getMonthlyCollectionsByProperty(currentPeriodStart());
    const property = monthly.properties.find((p) => p.propertyId === id);
    if (!property) notFound();
    return (
      <MobilePlazaDetail
        property={property}
        back={backTarget(from, { href: "/plazas", label: "Propiedades" })}
      />
    );
  }

  const { tenantId, dbUser } = await requireAuth();
  const roles = await getUserRoleCodes(dbUser.id);
  // Mismo criterio que tenía el reporte por inmueble: solo roles internos.
  const canSee =
    roles.includes("MASTER") ||
    roles.includes("ADMIN") ||
    roles.includes("ACCOUNTANT") ||
    roles.includes("OWNER");
  if (!canSee) redirect("/cuenta-no-autorizada?motivo=rol");

  const currentYear = new Date().getUTCFullYear();
  const year = yearParam && /^\d{4}$/.test(yearParam) ? Number(yearParam) : currentYear;

  const detail = await getPropertyDetail(id, year);
  if (!detail) notFound();

  const can = (code: string) => hasPermission(dbUser.id, code);
  const [
    years,
    kpiSet,
    legalEntities,
    cadastral,
    cadastralProperties,
    expenses,
    expenseCategories,
    expenseProperties,
    maintenances,
    maintenanceProperties,
    editProperty,
    deleteProperty,
    createUnit,
    createContract,
    updateContract,
    registerPayment,
    createCadastral,
    updateCadastral,
    createExpense,
    updateExpense,
    createMaintenance,
    updateMaintenance,
    canDownloadPdf,
    extras,
    createGuarantee,
    updateGuarantee,
    createInvestment,
    updateInvestment,
    createPromoterLink,
    updatePromoterLink,
    seeHistory,
  ] = await Promise.all([
    getPropertyYears(id),
    getKpiSet(tenantId, { type: "property", id }, year),
    getLegalEntities(),
    getCadastralPayments({ propertyId: id }),
    getPropertiesForCadastralForm(),
    getExpenses({ propertyId: id, year }),
    getExpenseCategories(),
    getPropertiesForExpenseForm(),
    getMaintenances({ propertyId: id, year }),
    getPropertiesForMaintenanceForm(),
    can("property.update"),
    can("property.delete"),
    can("unit.create"),
    can("contract.create"),
    can("contract.update"),
    can("payment.register"),
    can("cadastral.create"),
    can("cadastral.update"),
    can("expense.create"),
    can("expense.update"),
    can("maintenance.create"),
    can("maintenance.update"),
    canExportFinancials(dbUser.id),
    getPropertyExtras(id, year),
    can("guarantee.create"),
    can("guarantee.update"),
    can("investment.create"),
    can("investment.update"),
    can("promoter.create"),
    can("promoter.update"),
    canAccessAudit(dbUser.id),
  ]);

  const availableYears = Array.from(new Set([...years, year, currentYear + 1])).sort(
    (a, b) => b - a,
  );
  const initialTab = parsePropertyDetailTab(tab, { canSeeHistory: seeHistory });
  const back = from
    ? { href: `/legal-entity/${from}?year=${year}`, label: "Razón social" }
    : {
        href: detail.property.isPlaza ? "/plazas" : "/plazas?tab=inmuebles",
        label: "Propiedades",
      };

  return (
    <PropertyDetailView
      detail={detail}
      years={availableYears}
      initialTab={initialTab}
      back={back}
      kpiSlot={<KpiGrid kpiSet={kpiSet} />}
      perms={{
        editProperty,
        deleteProperty,
        createUnit,
        createContract,
        updateContract,
        registerPayment,
        createCadastral,
        updateCadastral,
        createExpense,
        updateExpense,
        createMaintenance,
        updateMaintenance,
        createGuarantee,
        updateGuarantee,
        createInvestment,
        updateInvestment,
        createPromoterLink,
        updatePromoterLink,
        seeHistory,
      }}
      canDownloadPdf={canDownloadPdf}
      legalEntities={legalEntities}
      cadastral={cadastral}
      cadastralProperties={cadastralProperties}
      expenses={expenses}
      expenseCategories={expenseCategories}
      expenseProperties={expenseProperties}
      maintenances={maintenances}
      maintenanceProperties={maintenanceProperties}
      extras={extras}
    />
  );
}
