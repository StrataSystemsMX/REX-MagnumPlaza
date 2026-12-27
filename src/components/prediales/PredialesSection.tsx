import { PredialesTable } from "@/components/prediales/PredialesTable";
import { requireAuth } from "@/server/auth/get-session";
import { hasPermission, requireInternalRole } from "@/server/auth/permissions";
import {
  getCadastralPayments,
  getCadastralYears,
  getPropertiesForCadastralForm,
} from "@/server/services/cadastral-queries";
import { getLegalEntities } from "@/server/services/properties-queries";

/**
 * Prediales de todos los inmuebles. Vive como pestaña de Propiedades
 * (/plazas?tab=prediales); /prediales redirige aquí.
 */
export async function PredialesSection({
  year,
  propertyId,
}: {
  year?: string;
  propertyId?: string;
}) {
  const { dbUser } = await requireAuth();
  await requireInternalRole(dbUser.id);

  const yearsAvailable = await getCadastralYears();
  const currentYear = new Date().getUTCFullYear();
  const fallbackYear = yearsAvailable[0] ?? currentYear;
  const selectedYear = year ? Number.parseInt(year, 10) || fallbackYear : fallbackYear;

  const [payments, properties, legalEntities, canCreate, canUpdate, canDelete] =
    await Promise.all([
      getCadastralPayments({ year: selectedYear, propertyId }),
      getPropertiesForCadastralForm(),
      getLegalEntities(),
      hasPermission(dbUser.id, "expense.create"),
      hasPermission(dbUser.id, "expense.update"),
      hasPermission(dbUser.id, "expense.delete"),
    ]);

  const totals = payments.reduce(
    (acc, p) => {
      const amt = p.totalAmount ?? 0;
      acc.total += amt;
      if (p.isPaid) acc.paid += amt;
      else if (p.paidByThirdPartyName) acc.thirdParty += amt;
      else acc.pending += amt;
      return acc;
    },
    { total: 0, paid: 0, pending: 0, thirdParty: 0 },
  );

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Impuesto predial anual por inmueble. Se paga en la página del ayuntamiento con la clave
        catastral y el RFC.
      </p>
      <PredialesTable
        payments={payments}
        properties={properties}
        legalEntities={legalEntities}
        yearsAvailable={yearsAvailable.length > 0 ? yearsAvailable : [currentYear]}
        selectedYear={selectedYear}
        totals={totals}
        canCreate={canCreate}
        canUpdate={canUpdate}
        canDelete={canDelete}
      />
    </div>
  );
}
