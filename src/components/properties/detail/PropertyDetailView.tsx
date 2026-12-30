"use client";

import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Camera,
  FileDown,
  Info,
  MapPin,
  Pencil,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { DependentsWarning } from "@/components/historial/DangerConfirmDialog";
import { PropertyForm } from "@/components/forms/PropertyForm";
import { PropertyPhotoGallery } from "@/components/properties/PropertyPhotoGallery";
import {
  PropertyContractsTab,
  PropertyUnitsTab,
} from "@/components/properties/detail/PropertyLeasingTabs";
import {
  PropertyCollectionsTab,
  PropertyExpensesTab,
  PropertyPredialTab,
} from "@/components/properties/detail/PropertyFinanceTabs";
import {
  PropertyInsuranceDocsTab,
  PropertyMaintenanceTab,
} from "@/components/properties/detail/PropertyOpsTabs";
import {
  PropertyBudgetTab,
  PropertyGuaranteesTab,
  PropertyInvestmentsTab,
  PropertyMarketingTab,
} from "@/components/properties/detail/PropertyAssetsTabs";
import {
  PropertyDirectoryTab,
  PropertyGeneralDocsCard,
  PropertyHistoryTab,
  PropertyNoticesTab,
} from "@/components/properties/detail/PropertyPeopleTabs";
import {
  hiddenPropertyDetailTabs,
  PROPERTY_DETAIL_GROUPS,
  propertyDetailTabLabel,
  type PropertyDetailTab,
} from "@/components/properties/detail/property-detail-tabs";
import { DetailStat as Stat } from "@/components/properties/detail/DetailStat";
import { YearNavigator } from "@/components/shared/yearly-matrix/YearlyMatrixParts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { CadastralListItem, CadastralPropertyOption } from "@/server/services/cadastral-queries";
import type {
  ExpenseCategoryOption,
  ExpenseListItem,
  ExpensePropertyOption,
} from "@/server/services/expenses-queries";
import type { MaintenanceRow, PropertyForMaintenance } from "@/server/services/maintenances-queries";
import { actionCountSubjectDependents } from "@/server/services/audit-actions";
import type { DependentCounts } from "@/server/services/audit-undo";
import { actionDeleteProperty } from "@/server/services/properties";
import type { LegalEntityOption } from "@/server/services/properties-queries";
import type { PropertyAlert, PropertyDetail } from "@/server/services/property-detail-queries";
import type { PropertyExtras } from "@/server/services/property-extras-queries";
import { formatMXN } from "@/shared/format-currency";
import { formatMonthShort } from "@/shared/format-date";
import { propertyStatusLabel, propertyTypeLabel } from "@/shared/i18n/enums";
import { cn } from "@/shared/utils";

export interface PropertyDetailPerms {
  editProperty: boolean;
  deleteProperty: boolean;
  createUnit: boolean;
  createContract: boolean;
  updateContract: boolean;
  registerPayment: boolean;
  createCadastral: boolean;
  updateCadastral: boolean;
  createExpense: boolean;
  updateExpense: boolean;
  createMaintenance: boolean;
  updateMaintenance: boolean;
  createGuarantee: boolean;
  updateGuarantee: boolean;
  createInvestment: boolean;
  updateInvestment: boolean;
  createPromoterLink: boolean;
  updatePromoterLink: boolean;
  /** Historial de cambios: mismo permiso que el Historial global (MASTER/ADMIN). */
  seeHistory: boolean;
}

interface Props {
  detail: PropertyDetail;
  years: ReadonlyArray<number>;
  initialTab: PropertyDetailTab;
  back: { href: string; label: string };
  /** KpiGrid renderizado en el servidor (sus íconos no cruzan al cliente). */
  kpiSlot: ReactNode;
  perms: PropertyDetailPerms;
  canDownloadPdf: boolean;
  legalEntities: ReadonlyArray<LegalEntityOption>;
  cadastral: ReadonlyArray<CadastralListItem>;
  cadastralProperties: ReadonlyArray<CadastralPropertyOption>;
  expenses: ReadonlyArray<ExpenseListItem>;
  expenseCategories: ReadonlyArray<ExpenseCategoryOption>;
  expenseProperties: ReadonlyArray<ExpensePropertyOption>;
  maintenances: ReadonlyArray<MaintenanceRow>;
  maintenanceProperties: ReadonlyArray<PropertyForMaintenance>;
  extras: PropertyExtras;
}

export function PropertyDetailView(props: Props) {
  const { detail, years, initialTab, back, kpiSlot, perms, canDownloadPdf } = props;
  const { property, summary, year } = detail;
  const router = useRouter();
  const [tab, setTab] = useState<PropertyDetailTab>(initialTab);
  const [editOpen, setEditOpen] = useState(false);
  const [photosOpen, setPhotosOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteDeps, setDeleteDeps] = useState<DependentCounts | null>(null);
  const [deleting, startDelete] = useTransition();

  // Al abrir la confirmación, cuenta locales/contratos/pagos para el aviso.
  useEffect(() => {
    if (!deleteOpen) return;
    let active = true;
    actionCountSubjectDependents("Property", property.id)
      .then((d) => {
        if (active) setDeleteDeps(d);
      })
      .catch(() => {
        if (active) setDeleteDeps(null);
      });
    return () => {
      active = false;
    };
  }, [deleteOpen, property.id]);

  function confirmDelete() {
    startDelete(async () => {
      try {
        await actionDeleteProperty(property.id);
        toast.success(`${property.isPlaza ? "Plaza" : "Inmueble"} "${property.name}" eliminado.`);
        router.push(property.isPlaza ? "/plazas" : "/plazas?tab=inmuebles");
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Error al eliminar.");
      }
    });
  }

  function changeTab(next: PropertyDetailTab) {
    setTab(next);
    // Keep the tab in the URL so refresh/back keep the user where they were.
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url.toString());
  }

  const occupancyPct =
    summary.totalUnits > 0 ? Math.round((summary.occupiedUnits / summary.totalUnits) * 100) : 0;

  const { extras } = props;
  const overdueByLessee = useMemo(() => {
    const lesseeByContract = new Map(detail.contracts.map((c) => [c.id, c.lesseeId]));
    const acc: Record<string, number> = {};
    for (const r of detail.overdueRents) {
      const lesseeId = lesseeByContract.get(r.contractId);
      if (lesseeId) acc[lesseeId] = (acc[lesseeId] ?? 0) + r.balance;
    }
    return acc;
  }, [detail.contracts, detail.overdueRents]);
  const vacantUnits = useMemo(
    () =>
      detail.units
        .filter((u) => u.status === "DISPONIBLE" && !u.isGroupedChild)
        .map((u) => ({ id: u.id, label: u.label, estimatedRent: u.estimatedRent })),
    [detail.units],
  );
  const counts: Partial<Record<PropertyDetailTab, { n: number; danger?: boolean }>> = {
    locales: { n: summary.totalUnits },
    inquilinos: { n: extras.directory.filter((d) => d.isCurrent).length },
    contratos: { n: detail.contracts.length },
    ...(extras.guarantees.contractsWithout.length > 0
      ? { fianzas: { n: extras.guarantees.contractsWithout.length, danger: true } }
      : {}),
    ...(extras.marketing.totals.pendingLeads > 0
      ? { comercializacion: { n: extras.marketing.totals.pendingLeads, danger: true } }
      : {}),
    ...(detail.overdueRents.length > 0
      ? {
          cobranza: { n: detail.overdueRents.length, danger: true },
          avisos: { n: Object.keys(overdueByLessee).length, danger: true },
        }
      : {}),
  };

  return (
    <div className="space-y-6">
      {/* ---------------------------------------------------------------- */}
      <header className="space-y-3">
        <Button variant="ghost" size="sm" render={<Link href={back.href} />}>
          <ArrowLeft className="size-4" />
          {back.label}
        </Button>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-4">
            {property.coverPhotoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={property.coverPhotoUrl}
                alt={property.name}
                className="size-16 shrink-0 rounded-lg object-cover"
              />
            ) : (
              <div className="flex size-16 shrink-0 items-center justify-center rounded-lg bg-muted">
                <Building2 className="size-7 text-muted-foreground" />
              </div>
            )}
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight">{property.name}</h1>
                <Badge variant="outline">{propertyTypeLabel(property.type)}</Badge>
                <Badge variant={property.status === "BLOQUEADO" ? "destructive" : "secondary"}>
                  {propertyStatusLabel(property.status)}
                </Badge>
              </div>
              {property.address ? (
                <p className="flex items-center gap-1 text-sm text-muted-foreground">
                  <MapPin className="size-3.5" />
                  {property.address}
                </p>
              ) : null}
              <p className="text-xs text-muted-foreground">
                Dueña: <span className="font-medium text-foreground">{property.ownerEntity.code}</span>
                {" · "}Administra:{" "}
                <span className="font-medium text-foreground">{property.managerEntity.code}</span>
                {property.cadastralKey ? <> · Clave catastral {property.cadastralKey}</> : null}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <YearNavigator year={year} availableYears={years} />
            {canDownloadPdf ? (
              <Button
                variant="outline"
                size="sm"
                render={<a href={`/api/reportes/inmueble/${property.id}/pdf?year=${year}`} />}
              >
                <FileDown className="size-4" />
                PDF
              </Button>
            ) : null}
            <Button variant="outline" size="sm" onClick={() => setPhotosOpen(true)}>
              <Camera className="size-4" />
              Fotos
            </Button>
            {perms.editProperty ? (
              <Button size="sm" onClick={() => setEditOpen(true)}>
                <Pencil className="size-4" />
                Editar
              </Button>
            ) : null}
          </div>
        </div>
      </header>

      {/* ---------------------------------------------------------------- */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat
          label="Ocupación"
          value={`${summary.occupiedUnits}/${summary.totalUnits}`}
          sub={`${occupancyPct}% rentado`}
        />
        <Stat label="Renta contratada" value={formatMXN(summary.contractedMonthly)} sub="mensual vigente" />
        <Stat label={`Cobrado ${year}`} value={formatMXN(summary.yearIncome)} sub="pagos recibidos" />
        <Stat
          label="Adeudo vencido"
          value={formatMXN(summary.overdueTotal)}
          sub={summary.overdueTotal > 0 ? "por cobrar" : "al corriente"}
          tone={summary.overdueTotal > 0 ? "danger" : "success"}
        />
        <Stat
          label={`Egresos ${year}`}
          value={formatMXN(summary.yearExpenses + summary.yearPredial)}
          sub={`incluye predial ${formatMXN(summary.yearPredial)}`}
        />
        <Stat
          label={`Neto ${year}`}
          value={formatMXN(summary.yearNet)}
          sub="cobrado − egresos"
          tone={summary.yearNet < 0 ? "danger" : "default"}
        />
      </div>

      {/* ---------------------------------------------------------------- */}
      <div className="grid gap-6 lg:grid-cols-[12.5rem_minmax(0,1fr)]">
        <SectionNav
          active={tab}
          onSelect={changeTab}
          counts={counts}
          hidden={hiddenPropertyDetailTabs({
            canSeeHistory: perms.seeHistory,
            hasPredial: Boolean(property.cadastralKey) || props.cadastral.length > 0,
          })}
        />

        <section aria-label={propertyDetailTabLabel(tab)} className="min-w-0 space-y-6">
          {tab === "resumen" ? (
            <>
              <AlertsCard alerts={detail.alerts} onGoToTab={changeTab} />
              <section className="space-y-3">
                <h2 className="text-sm font-semibold text-muted-foreground">
                  Indicadores clave · {year}
                </h2>
                {kpiSlot}
              </section>
              <MonthlyTable detail={detail} />
            </>
          ) : null}

          {tab === "locales" ? <PropertyUnitsTab detail={detail} perms={perms} /> : null}

          {tab === "inquilinos" ? (
            <PropertyDirectoryTab
              directory={extras.directory}
              overdueByLessee={overdueByLessee}
              isPlaza={property.isPlaza}
            />
          ) : null}

          {tab === "contratos" ? <PropertyContractsTab detail={detail} perms={perms} /> : null}

          {tab === "fianzas" ? (
            <PropertyGuaranteesTab
              data={extras.guarantees}
              isPlaza={property.isPlaza}
              canCreate={perms.createGuarantee}
              canUpdate={perms.updateGuarantee}
            />
          ) : null}

          {tab === "comercializacion" ? (
            <PropertyMarketingTab
              marketing={extras.marketing}
              vacantUnits={vacantUnits}
              canCreate={perms.createPromoterLink}
              canUpdate={perms.updatePromoterLink}
            />
          ) : null}

          {tab === "mantenimiento" ? (
            <PropertyMaintenanceTab
              detail={detail}
              perms={perms}
              maintenances={props.maintenances}
              properties={props.maintenanceProperties}
            />
          ) : null}

          {tab === "cobranza" ? <PropertyCollectionsTab detail={detail} perms={perms} /> : null}

          {tab === "avisos" ? (
            <PropertyNoticesTab
              overdueRents={detail.overdueRents}
              contracts={detail.contracts}
              directory={extras.directory}
              notifications={extras.notifications}
              lesseeNames={extras.lesseeNames}
              canSend={perms.registerPayment}
            />
          ) : null}

          {tab === "predial" ? (
            <PropertyPredialTab
              detail={detail}
              perms={perms}
              cadastral={props.cadastral}
              cadastralProperties={props.cadastralProperties}
              legalEntities={props.legalEntities}
            />
          ) : null}

          {tab === "egresos" ? (
            <PropertyExpensesTab
              detail={detail}
              perms={perms}
              expenses={props.expenses}
              categories={props.expenseCategories}
              properties={props.expenseProperties}
              legalEntities={props.legalEntities}
            />
          ) : null}

          {tab === "obras" ? (
            <PropertyInvestmentsTab
              projects={extras.investments}
              legalEntities={props.legalEntities}
              property={{ id: property.id, name: property.name, ownerEntityId: property.ownerEntity.id }}
              canCreate={perms.createInvestment}
              canUpdate={perms.updateInvestment}
            />
          ) : null}

          {tab === "presupuesto" ? (
            <PropertyBudgetTab budget={extras.budget} months={detail.months} year={year} />
          ) : null}

          {tab === "seguro" ? (
            <>
              <PropertyInsuranceDocsTab
                detail={detail}
                perms={perms}
                onEditProperty={() => setEditOpen(true)}
              />
              <PropertyGeneralDocsCard
                propertyId={property.id}
                documents={extras.generalDocuments}
                canManage={perms.editProperty}
              />
            </>
          ) : null}

          {tab === "historial" && perms.seeHistory ? (
            <PropertyHistoryTab propertyId={property.id} />
          ) : null}
        </section>
      </div>

      {/* ---------------------------------------------------------------- */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Editar {property.isPlaza ? "plaza" : "inmueble"}</DialogTitle>
            <DialogDescription>
              Datos generales, razones sociales y seguro de {property.name}.
            </DialogDescription>
          </DialogHeader>
          <PropertyForm
            legalEntities={props.legalEntities}
            lockedType={property.isPlaza ? "PLAZA_COMERCIAL" : undefined}
            excludedTypes={property.isPlaza ? undefined : ["PLAZA_COMERCIAL"]}
            initial={{
              id: property.id,
              name: property.name,
              type: property.type,
              status: property.status,
              address: property.address ?? "",
              ownerEntityId: property.ownerEntity.id,
              managerEntityId: property.managerEntity.id,
              cadastralKey: property.cadastralKey,
              latitude: property.latitude,
              longitude: property.longitude,
              totalArea: property.totalArea,
              notes: property.notes,
              insuranceProvider: property.insuranceProvider,
              insurancePolicyNumber: property.insurancePolicyNumber,
              insuranceExpiresAt: property.insuranceExpiresAt,
            }}
            submitLabel="Guardar cambios"
            onSuccess={() => {
              setEditOpen(false);
              router.refresh();
            }}
            secondaryAction={
              perms.deleteProperty ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setEditOpen(false);
                    setDeleteDeps(null);
                    setDeleteOpen(true);
                  }}
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 className="size-4" />
                  Eliminar
                </Button>
              ) : undefined
            }
          />
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={(o) => !deleting && setDeleteOpen(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              ¿Eliminar {property.isPlaza ? "plaza" : "inmueble"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Se marcará como inactivo &quot;{property.name}&quot;. Sus locales, contratos y pagos
              históricos se conservan; podrás restaurarlo desde el historial.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteDeps ? <DependentsWarning dependents={deleteDeps} /> : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                confirmDelete();
              }}
              disabled={deleting}
            >
              {deleting ? "Eliminando..." : "Eliminar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={photosOpen} onOpenChange={setPhotosOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Fotos de {property.name}</DialogTitle>
          </DialogHeader>
          <PropertyPhotoGallery
            propertyId={property.id}
            photos={property.photos}
            canEdit={perms.editProperty}
            isPlaza={property.isPlaza}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ============================================================================

function SectionNav({
  active,
  onSelect,
  counts,
  hidden,
}: {
  active: PropertyDetailTab;
  onSelect: (tab: PropertyDetailTab) => void;
  counts: Partial<Record<PropertyDetailTab, { n: number; danger?: boolean }>>;
  hidden: ReadonlyArray<PropertyDetailTab>;
}) {
  return (
    // Menú lateral en pantallas anchas; en angostas se vuelve una fila con scroll.
    <nav
      aria-label="Secciones del inmueble"
      className="flex gap-4 overflow-x-auto pb-1 lg:sticky lg:top-4 lg:flex-col lg:gap-3 lg:self-start lg:overflow-visible lg:pb-0"
    >
      {PROPERTY_DETAIL_GROUPS.map((group) => {
        const tabs = group.tabs.filter((t) => !hidden.includes(t));
        if (tabs.length === 0) return null;
        return (
          <div key={group.label ?? "inicio"} className="flex shrink-0 gap-1 lg:flex-col">
            {group.label ? (
              <p className="hidden px-3 pb-0.5 pt-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground lg:block">
                {group.label}
              </p>
            ) : null}
            {tabs.map((t) => {
              const count = counts[t];
              const isActive = active === t;
              return (
                <button
                  key={t}
                  type="button"
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => onSelect(t)}
                  className={cn(
                    "flex items-center justify-between gap-2 whitespace-nowrap rounded-md px-3 py-1.5 text-left text-sm transition-colors",
                    isActive
                      ? "bg-primary/10 font-medium text-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {propertyDetailTabLabel(t)}
                  {count ? <Count n={count.n} danger={count.danger} /> : null}
                </button>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}

function Count({ n, danger = false }: { n: number; danger?: boolean }) {
  return (
    <span
      className={cn(
        "ml-1.5 rounded-full px-1.5 text-[11px] tabular-nums",
        danger ? "bg-destructive/15 text-destructive" : "bg-muted text-muted-foreground",
      )}
    >
      {n}
    </span>
  );
}

function AlertsCard({
  alerts,
  onGoToTab,
}: {
  alerts: ReadonlyArray<PropertyAlert>;
  onGoToTab: (tab: PropertyDetailTab) => void;
}) {
  if (alerts.length === 0) {
    return (
      <Card size="sm">
        <CardContent className="flex items-center gap-2 text-sm text-muted-foreground">
          <Info className="size-4" />
          Sin pendientes: cobranza al corriente, contratos vigentes y seguro en orden.
        </CardContent>
      </Card>
    );
  }
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <AlertTriangle className="size-4 text-amber-500" />
          Pendientes ({alerts.length})
        </CardTitle>
      </CardHeader>
      <CardContent className="divide-y">
        {alerts.map((a, i) => {
          const body = (
            <div className="flex items-start gap-3 py-2">
              <span
                className={cn(
                  "mt-1.5 size-2 shrink-0 rounded-full",
                  a.tone === "danger" && "bg-destructive",
                  a.tone === "warning" && "bg-amber-500",
                  a.tone === "info" && "bg-sky-500",
                )}
              />
              <div className="min-w-0">
                <p className="text-sm font-medium">{a.title}</p>
                <p className="text-xs text-muted-foreground">{a.detail}</p>
              </div>
            </div>
          );
          if (a.href) {
            return (
              <Link key={i} href={a.href} className="block rounded hover:bg-muted/50">
                {body}
              </Link>
            );
          }
          if (a.tab) {
            const target = a.tab as PropertyDetailTab;
            return (
              <button
                key={i}
                type="button"
                onClick={() => onGoToTab(target)}
                className="block w-full rounded text-left hover:bg-muted/50"
              >
                {body}
              </button>
            );
          }
          return <div key={i}>{body}</div>;
        })}
      </CardContent>
    </Card>
  );
}

function MonthlyTable({ detail }: { detail: PropertyDetail }) {
  const { months, summary, year } = detail;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Flujo por mes · {year}</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Mes</TableHead>
                <TableHead className="text-right">Cobrado</TableHead>
                <TableHead className="text-right">Egresos</TableHead>
                <TableHead className="text-right">Predial</TableHead>
                <TableHead className="text-right">Neto</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {months.map((m) => {
                const net = m.income - m.expenses - m.predial;
                return (
                  <TableRow key={m.month}>
                    <TableCell className="capitalize">
                      {formatMonthShort(new Date(Date.UTC(year, m.month, 1)))}
                    </TableCell>
                    <MoneyCell value={m.income} />
                    <MoneyCell value={m.expenses} />
                    <MoneyCell value={m.predial} />
                    <MoneyCell value={net} strong />
                  </TableRow>
                );
              })}
              <TableRow className="bg-muted/40 font-semibold">
                <TableCell>Total</TableCell>
                <MoneyCell value={summary.yearIncome} />
                <MoneyCell value={summary.yearExpenses} />
                <MoneyCell value={summary.yearPredial} />
                <MoneyCell value={summary.yearNet} strong />
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

export function MoneyCell({ value, strong = false }: { value: number; strong?: boolean }) {
  return (
    <TableCell
      className={cn(
        "text-right tabular-nums",
        value === 0 && "text-muted-foreground",
        strong && "font-medium",
        value < 0 && "text-destructive",
      )}
    >
      {value === 0 ? "—" : formatMXN(value)}
    </TableCell>
  );
}
