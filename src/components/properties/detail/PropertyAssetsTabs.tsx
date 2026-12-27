"use client";

import { Check, Copy, ExternalLink, Link2, Loader2, Plus, Wallet, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { GuaranteeStatusBadge } from "@/components/guarantees/GuaranteeStatusBadge";
import { NewGuaranteeDialog } from "@/components/guarantees/NewGuaranteeDialog";
import { ReturnGuaranteeDialog } from "@/components/guarantees/ReturnGuaranteeDialog";
import { NewInvestmentProjectDialog } from "@/components/inversiones/NewInvestmentProjectDialog";
import { RegisterInvestmentPaymentDialog } from "@/components/inversiones/RegisterInvestmentPaymentDialog";
import { DetailStat } from "@/components/properties/detail/DetailStat";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { InvestmentProjectListItem } from "@/server/services/inversiones-queries";
import {
  actionCreatePromoterLink,
  actionDeactivatePromoterLink,
  actionMarkLeadContacted,
} from "@/server/services/promoters";
import type { LegalEntityOption } from "@/server/services/properties-queries";
import type {
  PropertyBudget,
  PropertyGuarantees,
  PropertyMarketing,
} from "@/server/services/property-extras-queries";
import type { PropertyMonthRow } from "@/server/services/property-detail-queries";
import { formatMXN } from "@/shared/format-currency";
import { formatDate, formatMonthShort } from "@/shared/format-date";
import {
  investmentProjectStatusLabel,
  investmentProjectStatusVariant,
  leadSourceLabel,
} from "@/shared/i18n/enums";
import { cn } from "@/shared/utils";

function pct(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

// ============================================================================
// Fianzas y depósitos
// ============================================================================

export function PropertyGuaranteesTab({
  data,
  isPlaza,
  canCreate,
  canUpdate,
}: {
  data: PropertyGuarantees;
  isPlaza: boolean;
  canCreate: boolean;
  canUpdate: boolean;
}) {
  const { rows, contractsWithout, totals } = data;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <DetailStat
          label="En custodia"
          value={formatMXN(totals.held)}
          sub={`${totals.heldCount} ${totals.heldCount === 1 ? "depósito" : "depósitos"}`}
        />
        <DetailStat
          label="Devuelto"
          value={formatMXN(totals.returned)}
          sub={`${totals.returnedCount} ${totals.returnedCount === 1 ? "devolución" : "devoluciones"}`}
        />
        <DetailStat
          label="Contratos sin depósito"
          value={String(contractsWithout.length)}
          sub={contractsWithout.length > 0 ? "vigentes sin registrar" : "todos registrados"}
          tone={contractsWithout.length > 0 ? "warning" : "success"}
        />
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-sm">Depósitos en garantía ({rows.length})</CardTitle>
          {canCreate && contractsWithout.length > 0 ? (
            <NewGuaranteeDialog contracts={contractsWithout} />
          ) : null}
        </CardHeader>
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">
              No hay depósitos registrados en este inmueble.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{isPlaza ? "Local" : "Inmueble"}</TableHead>
                    <TableHead>Inquilino</TableHead>
                    <TableHead className="text-right">Depósito</TableHead>
                    <TableHead className="text-center">Recibido</TableHead>
                    <TableHead className="text-right">Devuelto</TableHead>
                    <TableHead className="text-center">Estado</TableHead>
                    <TableHead className="w-0" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((g) => {
                    const hasReturn = g.status === "PARTIALLY_RETURNED" || g.status === "RETURNED";
                    return (
                      <TableRow key={g.id}>
                        <TableCell className="font-medium">
                          {isPlaza ? g.contract.unit.code : g.contract.unit.property.name}
                          {isPlaza && g.contract.unit.name ? (
                            <span className="text-muted-foreground"> — {g.contract.unit.name}</span>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <Link href={`/lessees/${g.contract.lessee.id}`} className="hover:underline">
                            {g.contract.lessee.legalName}
                          </Link>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{formatMXN(g.amount, 2)}</TableCell>
                        <TableCell className="text-center text-xs text-muted-foreground">
                          {formatDate(g.receivedDate)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {g.returnedAmount !== null ? (
                            <span className="text-emerald-700 dark:text-emerald-300">
                              {formatMXN(g.returnedAmount, 2)}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          <GuaranteeStatusBadge status={g.status} />
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              title="Ver contrato"
                              aria-label="Ver contrato"
                              render={<Link href={`/contracts/${g.contractId}`} />}
                            >
                              <ExternalLink className="size-4" />
                            </Button>
                            {canUpdate ? (
                              <ReturnGuaranteeDialog
                                guaranteeId={g.id}
                                totalAmount={g.amount}
                                lesseeName={g.contract.lessee.legalName}
                                initial={
                                  hasReturn
                                    ? {
                                        returnedAmount: g.returnedAmount,
                                        returnedDate: g.returnedDate,
                                        deductions:
                                          g.deductions?.map((d) => ({
                                            concept: d.concept,
                                            amount: d.amount,
                                          })) ?? [],
                                        notes: g.notes,
                                      }
                                    : null
                                }
                              />
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ============================================================================
// Obras e inversiones
// ============================================================================

export function PropertyInvestmentsTab({
  projects,
  legalEntities,
  property,
  canCreate,
  canUpdate,
}: {
  projects: ReadonlyArray<InvestmentProjectListItem>;
  legalEntities: ReadonlyArray<LegalEntityOption>;
  property: { id: string; name: string; ownerEntityId: string };
  canCreate: boolean;
  canUpdate: boolean;
}) {
  const [paying, setPaying] = useState<{ id: string; name: string } | null>(null);
  const budget = projects.reduce((s, p) => s + p.budgetAmount, 0);
  const executed = projects.reduce((s, p) => s + p.executedAmount, 0);
  const open = projects.filter(
    (p) => p.status === "PLANNING" || p.status === "ACTIVE" || p.status === "PAUSED",
  ).length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <DetailStat label="Proyectos abiertos" value={String(open)} sub={`${projects.length} en total`} />
        <DetailStat label="Presupuesto" value={formatMXN(budget)} sub="suma de proyectos" />
        <DetailStat
          label="Ejercido"
          value={formatMXN(executed)}
          sub={`${pct(executed, budget)}% del presupuesto`}
          tone={executed > budget && budget > 0 ? "danger" : "default"}
        />
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-sm">Obras e inversiones ({projects.length})</CardTitle>
          {canCreate ? (
            <NewInvestmentProjectDialog
              legalEntities={legalEntities}
              properties={[{ id: property.id, name: property.name }]}
              defaultPropertyId={property.id}
              defaultLegalEntityId={property.ownerEntityId}
            />
          ) : null}
        </CardHeader>
        <CardContent className="p-0">
          {projects.length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">
              No hay obras ni inversiones ligadas a {property.name}.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Proyecto</TableHead>
                    <TableHead>Razón social</TableHead>
                    <TableHead className="text-center">Estado</TableHead>
                    <TableHead className="text-center">Inicio</TableHead>
                    <TableHead className="text-right">Presupuesto</TableHead>
                    <TableHead className="text-right">Ejercido</TableHead>
                    <TableHead className="w-40">Avance</TableHead>
                    <TableHead className="w-0" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {projects.map((p) => {
                    const progress = pct(p.executedAmount, p.budgetAmount);
                    const canPay =
                      canUpdate && p.status !== "COMPLETED" && p.status !== "CANCELLED";
                    return (
                      <TableRow key={p.id}>
                        <TableCell className="max-w-[16rem]">
                          <p className="truncate font-medium" title={p.name}>
                            {p.name}
                          </p>
                          {p.description ? (
                            <p className="truncate text-xs text-muted-foreground" title={p.description}>
                              {p.description}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-xs">{p.legalEntity.code}</TableCell>
                        <TableCell className="text-center">
                          <Badge variant={investmentProjectStatusVariant(p.status)}>
                            {investmentProjectStatusLabel(p.status)}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-center text-xs text-muted-foreground">
                          {formatDate(p.startDate)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{formatMXN(p.budgetAmount)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatMXN(p.executedAmount)}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                              <div
                                className={cn(
                                  "h-full rounded-full",
                                  progress > 100 ? "bg-destructive" : "bg-primary",
                                )}
                                style={{ width: `${Math.min(progress, 100)}%` }}
                              />
                            </div>
                            <span className="w-9 text-right text-xs tabular-nums text-muted-foreground">
                              {progress}%
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {p.payments.length} {p.payments.length === 1 ? "pago" : "pagos"}
                          </p>
                        </TableCell>
                        <TableCell>
                          {canPay ? (
                            <Button
                              variant="outline"
                              size="xs"
                              onClick={() => setPaying({ id: p.id, name: p.name })}
                            >
                              <Wallet className="size-3.5" />
                              Pago
                            </Button>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {paying ? (
        <RegisterInvestmentPaymentDialog
          projectId={paying.id}
          projectName={paying.name}
          open
          onClose={() => setPaying(null)}
        />
      ) : null}
    </div>
  );
}

// ============================================================================
// Presupuesto vs real (ingresos)
// ============================================================================

export function PropertyBudgetTab({
  budget,
  months,
  year,
}: {
  budget: PropertyBudget;
  months: ReadonlyArray<PropertyMonthRow>;
  year: number;
}) {
  const now = new Date();
  // Meses ya transcurridos del año (para comparar contra lo que ya debió entrar).
  const elapsed =
    year < now.getUTCFullYear() ? 12 : year > now.getUTCFullYear() ? 0 : now.getUTCMonth() + 1;
  const realByMonth = months.map((m) => m.income);
  const budgetToDate = budget.monthly.slice(0, elapsed).reduce((a, b) => a + b, 0);
  const realToDate = realByMonth.slice(0, elapsed).reduce((a, b) => a + b, 0);
  const realYear = realByMonth.reduce((a, b) => a + b, 0);

  if (budget.lines.length === 0) {
    return (
      <Card>
        <CardContent className="space-y-3 py-6 text-sm">
          <p className="font-medium">No hay presupuesto de ingresos ligado a este inmueble en {year}.</p>
          <p className="text-muted-foreground">
            En Presupuesto, abre la línea de ingreso de este inmueble y elige el inmueble en el campo
            &quot;Inmueble&quot;. Aquí verás mes a mes lo presupuestado contra lo cobrado.
          </p>
          <Button variant="outline" size="sm" render={<Link href={`/presupuesto?year=${year}`} />}>
            Ir a Presupuesto {year}
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <DetailStat label={`Presupuesto ${year}`} value={formatMXN(budget.total)} sub="ingresos del año" />
        <DetailStat
          label="Cobrado a la fecha"
          value={formatMXN(realToDate)}
          sub={`vs ${formatMXN(budgetToDate)} presupuestado`}
          tone={realToDate >= budgetToDate ? "success" : "warning"}
        />
        <DetailStat
          label="Cumplimiento"
          value={`${pct(realToDate, budgetToDate)}%`}
          sub={elapsed > 0 ? `${elapsed} ${elapsed === 1 ? "mes" : "meses"} transcurridos` : "año por empezar"}
          tone={realToDate >= budgetToDate ? "success" : "warning"}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Ingresos presupuestados vs cobrados · {year}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Mes</TableHead>
                  <TableHead className="text-right">Presupuesto</TableHead>
                  <TableHead className="text-right">Cobrado</TableHead>
                  <TableHead className="text-right">Diferencia</TableHead>
                  <TableHead className="text-right">Cumplimiento</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {budget.monthly.map((planned, i) => {
                  const real = realByMonth[i] ?? 0;
                  const diff = real - planned;
                  const future = i >= elapsed;
                  return (
                    <TableRow key={i} className={cn(future && "text-muted-foreground")}>
                      <TableCell className="capitalize">
                        {formatMonthShort(new Date(Date.UTC(year, i, 1)))}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatMXN(planned)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatMXN(real)}</TableCell>
                      <TableCell
                        className={cn(
                          "text-right tabular-nums",
                          !future && diff < 0 && "text-destructive",
                          !future && diff > 0 && "text-emerald-600 dark:text-emerald-400",
                        )}
                      >
                        {future ? "—" : formatMXN(diff)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {future || planned === 0 ? "—" : `${pct(real, planned)}%`}
                      </TableCell>
                    </TableRow>
                  );
                })}
                <TableRow className="font-semibold">
                  <TableCell>Total</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMXN(budget.total)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMXN(realYear)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMXN(realYear - budget.total)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pct(realYear, budget.total)}%</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card size="sm">
        <CardContent className="space-y-2 text-xs text-muted-foreground">
          <p className="font-medium text-foreground">Líneas de presupuesto ligadas</p>
          <ul className="space-y-1">
            {budget.lines.map((l) => (
              <li key={l.id} className="flex justify-between gap-4">
                <span>
                  {l.conceptLabel} <span className="text-muted-foreground">· {l.entityCode}</span>
                </span>
                <span className="tabular-nums">{formatMXN(l.total)}</span>
              </li>
            ))}
          </ul>
          <p>Los egresos del presupuesto se manejan por razón social, no por inmueble.</p>
        </CardContent>
      </Card>
    </div>
  );
}

// ============================================================================
// Comercialización (vacantes, ligas de promotor e interesados)
// ============================================================================

export interface VacantUnit {
  id: string;
  label: string;
  estimatedRent: number | null;
}

export function PropertyMarketingTab({
  marketing,
  vacantUnits,
  canCreate,
  canUpdate,
}: {
  marketing: PropertyMarketing;
  vacantUnits: ReadonlyArray<VacantUnit>;
  canCreate: boolean;
  canUpdate: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { activeLinks, leads, promoters, totals } = marketing;
  const linksByUnit = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of activeLinks) m.set(l.unitId, (m.get(l.unitId) ?? 0) + 1);
    return m;
  }, [activeLinks]);

  function publicUrl(token: string): string {
    return `${window.location.origin}/p/${token}`;
  }

  function copy(token: string) {
    navigator.clipboard
      .writeText(publicUrl(token))
      .then(() => toast.success("Liga copiada."))
      .catch(() => toast.error("No se pudo copiar la liga."));
  }

  function deactivate(linkId: string) {
    startTransition(async () => {
      try {
        await actionDeactivatePromoterLink(linkId);
        toast.success("Liga desactivada.");
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo desactivar.");
      }
    });
  }

  function toggleContacted(leadId: string, contacted: boolean) {
    startTransition(async () => {
      try {
        await actionMarkLeadContacted({ leadId, contacted });
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo actualizar.");
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <DetailStat
          label="Disponibles"
          value={String(vacantUnits.length)}
          sub="espacios sin rentar"
          tone={vacantUnits.length > 0 ? "warning" : "success"}
        />
        <DetailStat label="Ligas activas" value={String(activeLinks.length)} sub="con promotores" />
        <DetailStat label="Visitas" value={String(totals.visits)} sub="en ligas activas" />
        <DetailStat
          label="Interesados"
          value={String(totals.leads)}
          sub={`${totals.pendingLeads} sin seguimiento`}
          tone={totals.pendingLeads > 0 ? "warning" : "default"}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-sm">Espacios disponibles</CardTitle>
            {canCreate && vacantUnits.length > 0 ? (
              <NewLinkDialog promoters={promoters} units={vacantUnits} publicUrl={publicUrl} />
            ) : null}
          </CardHeader>
          <CardContent className="space-y-2">
            {vacantUnits.length === 0 ? (
              <p className="text-sm text-muted-foreground">Todo está rentado.</p>
            ) : (
              vacantUnits.map((u) => (
                <div key={u.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-medium">{u.label}</span>
                  <span className="text-xs text-muted-foreground">
                    {u.estimatedRent ? `${formatMXN(u.estimatedRent)}/mes` : "sin renta estimada"}
                    {" · "}
                    {linksByUnit.get(u.id) ?? 0} {linksByUnit.get(u.id) === 1 ? "liga" : "ligas"}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Ligas activas ({activeLinks.length})</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {activeLinks.length === 0 ? (
              <p className="px-6 pb-6 text-sm text-muted-foreground">
                No hay ligas públicas activas para este inmueble.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Espacio</TableHead>
                      <TableHead>Promotor</TableHead>
                      <TableHead className="text-right">Visitas</TableHead>
                      <TableHead className="text-right">Interesados</TableHead>
                      <TableHead className="text-center">Vence</TableHead>
                      <TableHead className="w-0" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activeLinks.map((l) => (
                      <TableRow key={l.id}>
                        <TableCell className="font-medium">{l.unitLabel}</TableCell>
                        <TableCell>{l.promoterName}</TableCell>
                        <TableCell className="text-right tabular-nums">{l.visitCount}</TableCell>
                        <TableCell className="text-right tabular-nums">{l.leadCount}</TableCell>
                        <TableCell className="text-center text-xs text-muted-foreground">
                          {formatDate(l.expiresAt)}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              title="Copiar liga"
                              aria-label="Copiar liga"
                              onClick={() => copy(l.publicToken)}
                            >
                              <Copy className="size-4" />
                            </Button>
                            {canUpdate ? (
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                title="Desactivar liga"
                                aria-label="Desactivar liga"
                                disabled={pending}
                                onClick={() => deactivate(l.id)}
                              >
                                <XCircle className="size-4" />
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-sm">Interesados ({leads.length})</CardTitle>
          <Button variant="ghost" size="sm" render={<Link href="/promotores" />}>
            Promotores
            <ExternalLink className="size-3.5" />
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          {leads.length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">
              Todavía no llegan interesados por las ligas de este inmueble.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-center">Fecha</TableHead>
                    <TableHead>Nombre</TableHead>
                    <TableHead>Contacto</TableHead>
                    <TableHead>Espacio</TableHead>
                    <TableHead>Promotor</TableHead>
                    <TableHead className="text-center">Canal</TableHead>
                    <TableHead className="text-center">Seguimiento</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {leads.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="text-center text-xs text-muted-foreground">
                        {formatDate(l.createdAt)}
                      </TableCell>
                      <TableCell>
                        <p className="font-medium">{l.name ?? "Sin nombre"}</p>
                        {l.message ? (
                          <p className="line-clamp-1 max-w-xs text-xs text-muted-foreground" title={l.message}>
                            {l.message}
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-xs">
                        {l.phone ? <p>{l.phone}</p> : null}
                        {l.email ? <p className="text-muted-foreground">{l.email}</p> : null}
                      </TableCell>
                      <TableCell>{l.unitLabel}</TableCell>
                      <TableCell className="text-xs">{l.promoterName}</TableCell>
                      <TableCell className="text-center text-xs">{leadSourceLabel(l.source)}</TableCell>
                      <TableCell className="text-center">
                        <Button
                          variant={l.contacted ? "secondary" : "outline"}
                          size="xs"
                          disabled={!canUpdate || pending}
                          onClick={() => toggleContacted(l.id, !l.contacted)}
                        >
                          {l.contacted ? <Check className="size-3.5" /> : null}
                          {l.contacted ? "Contactado" : "Pendiente"}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function NewLinkDialog({
  promoters,
  units,
  publicUrl,
}: {
  promoters: ReadonlyArray<{ id: string; fullName: string }>;
  units: ReadonlyArray<VacantUnit>;
  publicUrl: (token: string) => string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [promoterId, setPromoterId] = useState("");
  const [unitId, setUnitId] = useState(units.length === 1 ? (units[0]?.id ?? "") : "");
  const [days, setDays] = useState("30");
  const [generated, setGenerated] = useState<string | null>(null);

  const promoterItems = useMemo(
    () => Object.fromEntries(promoters.map((p) => [p.id, p.fullName])),
    [promoters],
  );
  const unitItems = useMemo(() => Object.fromEntries(units.map((u) => [u.id, u.label])), [units]);

  function reset() {
    setPromoterId("");
    setUnitId(units.length === 1 ? (units[0]?.id ?? "") : "");
    setDays("30");
    setGenerated(null);
  }

  function submit() {
    const expiresInDays = Number(days);
    if (!promoterId) return toast.error("Elige un promotor.");
    if (!unitId) return toast.error("Elige el espacio.");
    if (!Number.isInteger(expiresInDays) || expiresInDays < 1 || expiresInDays > 365) {
      return toast.error("La vigencia debe ser de 1 a 365 días.");
    }
    startTransition(async () => {
      try {
        const { publicToken } = await actionCreatePromoterLink({ promoterId, unitId, expiresInDays });
        setGenerated(publicUrl(publicToken));
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo generar la liga.");
      }
    });
  }

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Link2 className="size-4" />
        Generar liga
      </Button>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (pending) return;
          setOpen(o);
          if (!o) reset();
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Liga pública para promotor</DialogTitle>
            <DialogDescription>
              El promotor comparte la liga; las visitas y los interesados quedan registrados aquí.
            </DialogDescription>
          </DialogHeader>

          {generated ? (
            <div className="space-y-3">
              <p className="text-sm">Liga generada:</p>
              <div className="flex items-center gap-2">
                <Input readOnly value={generated} className="font-mono text-xs" />
                <Button
                  variant="outline"
                  size="icon-sm"
                  aria-label="Copiar liga"
                  onClick={() =>
                    navigator.clipboard
                      .writeText(generated)
                      .then(() => toast.success("Liga copiada."))
                      .catch(() => toast.error("No se pudo copiar la liga."))
                  }
                >
                  <Copy className="size-4" />
                </Button>
              </div>
            </div>
          ) : promoters.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No hay promotores activos. Regístralos primero en{" "}
              <Link href="/promotores" className="underline">
                Promotores
              </Link>
              .
            </p>
          ) : (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label>Promotor</Label>
                <Select value={promoterId} onValueChange={(v) => v && setPromoterId(v)} items={promoterItems}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Selecciona..." />
                  </SelectTrigger>
                  <SelectContent>
                    {promoters.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.fullName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Espacio</Label>
                <Select value={unitId} onValueChange={(v) => v && setUnitId(v)} items={unitItems}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Selecciona..." />
                  </SelectTrigger>
                  <SelectContent>
                    {units.map((u) => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="link-days">Vigencia (días)</Label>
                <Input
                  id="link-days"
                  type="number"
                  min={1}
                  max={365}
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                />
              </div>
            </div>
          )}

          <DialogFooter>
            {generated ? (
              <Button
                onClick={() => {
                  setOpen(false);
                  reset();
                }}
              >
                Listo
              </Button>
            ) : (
              <Button onClick={submit} disabled={pending || promoters.length === 0}>
                {pending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                Generar
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
