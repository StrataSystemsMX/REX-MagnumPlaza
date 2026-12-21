"use client";

import { FileText, Plus, Receipt, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import {
  RegisterPaymentDialog,
  type RegisterPaymentDialogContext,
} from "@/components/collections/RegisterPaymentDialog";
import { ExpenseFormDialog } from "@/components/egresos/ExpenseFormDialog";
import { PredialFormDialog } from "@/components/prediales/PredialFormDialog";
import { PredialReceiptsDialog } from "@/components/prediales/PredialReceiptsDialog";
import { PredialRegisterPaymentDialog } from "@/components/prediales/PredialRegisterPaymentDialog";
import type { PropertyDetailPerms } from "@/components/properties/detail/PropertyDetailView";
import { RentStatusBadge } from "@/components/shared/RentStatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type {
  CadastralListItem,
  CadastralPropertyOption,
  CadastralStatus,
} from "@/server/services/cadastral-queries";
import type {
  ExpenseCategoryOption,
  ExpenseListItem,
  ExpensePropertyOption,
} from "@/server/services/expenses-queries";
import type { LegalEntityOption } from "@/server/services/properties-queries";
import type { PropertyDetail, PropertyDetailRent } from "@/server/services/property-detail-queries";
import { formatMXN } from "@/shared/format-currency";
import { formatDate, formatPeriodLong } from "@/shared/format-date";
import { paymentMethodLabel } from "@/shared/i18n/enums";
import { cn } from "@/shared/utils";

interface TabProps {
  detail: PropertyDetail;
  perms: PropertyDetailPerms;
}

// ============================================================================
// Cobranza y pagos
// ============================================================================

type RentFilter = "saldo" | "todas";

export function PropertyCollectionsTab({ detail, perms }: TabProps) {
  const [filter, setFilter] = useState<RentFilter>("saldo");
  const [payTarget, setPayTarget] = useState<RegisterPaymentDialogContext | null>(null);
  const now = Date.now();

  const rents = useMemo(() => {
    const list =
      filter === "saldo" ? detail.rents.filter((r) => r.balance > 0.005) : detail.rents;
    // Lo vencido primero, luego por periodo.
    return [...list].sort((a, b) => a.period.getTime() - b.period.getTime());
  }, [detail.rents, filter]);

  const totals = useMemo(() => {
    let overdue = 0;
    let upcoming = 0;
    for (const r of detail.rents) {
      if (r.balance <= 0.005) continue;
      if (r.dueDate.getTime() < now) overdue += r.balance;
      else upcoming += r.balance;
    }
    return { overdue, upcoming };
  }, [detail.rents, now]);

  function openPayment(r: PropertyDetailRent) {
    setPayTarget({
      rentId: r.id,
      amountDue: r.amountDue,
      amountPaid: r.amountPaid,
      amountWaived: r.amountWaived,
      period: r.period,
      lesseeName: r.lesseeName,
      unitLabel: r.unitLabel,
    });
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="text-sm">Rentas · {detail.year}</CardTitle>
            <p className="text-xs text-muted-foreground">
              Vencido{" "}
              <span className={cn("font-medium", totals.overdue > 0 && "text-destructive")}>
                {formatMXN(totals.overdue)}
              </span>
              {" · "}Por vencer <span className="font-medium">{formatMXN(totals.upcoming)}</span>
              {" · "}Incluye adeudos de años anteriores
            </p>
          </div>
          <SegmentedFilter
            value={filter}
            onChange={setFilter}
            options={[
              { value: "saldo", label: "Con saldo" },
              { value: "todas", label: "Todas" },
            ]}
          />
        </CardHeader>
        <CardContent className="p-0">
          {rents.length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">
              {filter === "saldo"
                ? "Sin saldos pendientes: todas las rentas están pagadas."
                : "No hay rentas generadas en este año."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Periodo</TableHead>
                    <TableHead>{detail.property.isPlaza ? "Local" : "Inmueble"}</TableHead>
                    <TableHead>Inquilino</TableHead>
                    <TableHead>Vence</TableHead>
                    <TableHead className="text-right">Renta</TableHead>
                    <TableHead className="text-right">Pagado</TableHead>
                    <TableHead className="text-right">Saldo</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead className="w-0" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rents.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="capitalize">{formatPeriodLong(r.period)}</TableCell>
                      <TableCell className="font-medium">{r.unitLabel}</TableCell>
                      <TableCell>{r.lesseeName}</TableCell>
                      <TableCell className="tabular-nums">{formatDate(r.dueDate)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatMXN(Number(r.amountDue))}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {Number(r.amountPaid) > 0 ? formatMXN(Number(r.amountPaid)) : "—"}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "text-right tabular-nums",
                          r.balance > 0.005 && r.dueDate.getTime() < now && "font-medium text-destructive",
                        )}
                      >
                        {r.balance > 0.005 ? formatMXN(r.balance) : "—"}
                        {r.lateFeeAccrued > 0 ? (
                          <p className="text-[11px] text-muted-foreground">
                            incl. recargos {formatMXN(r.lateFeeAccrued)}
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <RentStatusBadge status={r.status} />
                      </TableCell>
                      <TableCell className="text-right">
                        {perms.registerPayment && r.balance > 0.005 ? (
                          <Button variant="outline" size="xs" onClick={() => openPayment(r)}>
                            <Wallet className="size-3.5" />
                            Registrar pago
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">
            Pagos recibidos · {detail.year} ({detail.payments.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {detail.payments.length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">
              No se han registrado pagos en {detail.year}.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Fecha</TableHead>
                    <TableHead>{detail.property.isPlaza ? "Local" : "Inmueble"}</TableHead>
                    <TableHead>Inquilino</TableHead>
                    <TableHead>Renta de</TableHead>
                    <TableHead>Método</TableHead>
                    <TableHead>Referencia</TableHead>
                    <TableHead className="text-right">Monto</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.payments.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="tabular-nums">{formatDate(p.paymentDate)}</TableCell>
                      <TableCell className="font-medium">{p.unitLabel}</TableCell>
                      <TableCell>{p.lesseeName}</TableCell>
                      <TableCell className="capitalize">{formatPeriodLong(p.period)}</TableCell>
                      <TableCell>{paymentMethodLabel(p.method)}</TableCell>
                      <TableCell className="text-muted-foreground">{p.reference ?? "—"}</TableCell>
                      <TableCell className="text-right tabular-nums font-medium">
                        {formatMXN(p.amount, 2)}
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="bg-muted/40 font-semibold">
                    <TableCell colSpan={6}>Total cobrado</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatMXN(detail.summary.yearIncome, 2)}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <RegisterPaymentDialog
        context={payTarget}
        open={payTarget !== null}
        onOpenChange={(open) => {
          if (!open) setPayTarget(null);
        }}
      />
    </div>
  );
}

// ============================================================================
// Predial
// ============================================================================

function cadastralBadge(s: CadastralStatus) {
  switch (s) {
    case "PAID":
      return (
        <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950 dark:text-emerald-200">
          Pagado
        </Badge>
      );
    case "DUE":
      return <Badge variant="secondary">Pendiente</Badge>;
    case "OVERDUE":
      return <Badge variant="destructive">Vencido</Badge>;
    case "PAID_BY_THIRD_PARTY":
      return (
        <Badge className="bg-rose-100 text-rose-700 hover:bg-rose-100 dark:bg-rose-950 dark:text-rose-200">
          Paga tercero
        </Badge>
      );
  }
}

export function PropertyPredialTab({
  detail,
  perms,
  cadastral,
  cadastralProperties,
  legalEntities,
}: TabProps & {
  cadastral: ReadonlyArray<CadastralListItem>;
  cadastralProperties: ReadonlyArray<CadastralPropertyOption>;
  legalEntities: ReadonlyArray<LegalEntityOption>;
}) {
  const [formMode, setFormMode] = useState<"create" | "edit" | null>(null);
  const [formInitial, setFormInitial] = useState<CadastralListItem | null>(null);
  const [payTarget, setPayTarget] = useState<CadastralListItem | null>(null);
  const [receiptsTarget, setReceiptsTarget] = useState<CadastralListItem | null>(null);

  const thisProperty = useMemo(
    () => cadastralProperties.filter((p) => p.id === detail.property.id),
    [cadastralProperties, detail.property.id],
  );
  const hasCurrentYear = cadastral.some((c) => c.year === detail.year);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <CardTitle className="text-sm">Predial</CardTitle>
          <p className="text-xs text-muted-foreground">
            {detail.property.cadastralKey
              ? `Clave catastral ${detail.property.cadastralKey}`
              : "Sin clave catastral registrada"}
            {" · "}Dueña {detail.property.ownerEntity.code}
            {!hasCurrentYear ? ` · Falta registrar el predial ${detail.year}` : ""}
          </p>
        </div>
        {perms.createCadastral ? (
          <Button
            size="sm"
            onClick={() => {
              setFormInitial(null);
              setFormMode("create");
            }}
          >
            <Plus className="size-4" />
            Nuevo predial
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="p-0">
        {cadastral.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-muted-foreground">
            No hay prediales registrados para este inmueble.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Año</TableHead>
                  <TableHead className="text-right">Monto</TableHead>
                  <TableHead>Vence</TableHead>
                  <TableHead>Pagado</TableHead>
                  <TableHead>Paga</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead className="w-0" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {cadastral.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium tabular-nums">{c.year}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {c.totalAmount !== null ? formatMXN(c.totalAmount, 2) : "—"}
                    </TableCell>
                    <TableCell className="tabular-nums">{formatDate(c.dueDate)}</TableCell>
                    <TableCell className="tabular-nums">
                      {c.isPaid && c.paymentDate ? (
                        <>
                          {formatDate(c.paymentDate)}
                          {c.paidAmount !== null ? (
                            <p className="text-[11px] text-muted-foreground">
                              {formatMXN(c.paidAmount, 2)}
                            </p>
                          ) : null}
                        </>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="text-sm">
                      {c.paidByThirdPartyName
                        ? c.paidByThirdPartyName
                        : (c.payerEntity?.code ?? c.ownerEntity.code)}
                    </TableCell>
                    <TableCell>{cadastralBadge(c.status)}</TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      <div className="flex justify-end gap-1">
                        {perms.updateCadastral && !c.isPaid && !c.paidByThirdPartyName ? (
                          <Button variant="outline" size="xs" onClick={() => setPayTarget(c)}>
                            <Wallet className="size-3.5" />
                            Registrar pago
                          </Button>
                        ) : null}
                        <Button variant="ghost" size="xs" onClick={() => setReceiptsTarget(c)}>
                          <Receipt className="size-3.5" />
                          Recibos{c.documents.length > 0 ? ` (${c.documents.length})` : ""}
                        </Button>
                        {perms.updateCadastral ? (
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => {
                              setFormInitial(c);
                              setFormMode("edit");
                            }}
                          >
                            Editar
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

      <PredialFormDialog
        mode={formMode}
        initial={formInitial}
        properties={thisProperty}
        legalEntities={legalEntities}
        defaultYear={detail.year}
        defaultPropertyId={detail.property.id}
        onClose={() => {
          setFormMode(null);
          setFormInitial(null);
        }}
      />
      <PredialRegisterPaymentDialog target={payTarget} onClose={() => setPayTarget(null)} />
      <PredialReceiptsDialog
        target={receiptsTarget}
        canEdit={perms.updateCadastral}
        onClose={() => setReceiptsTarget(null)}
      />
    </Card>
  );
}

// ============================================================================
// Egresos
// ============================================================================

export function PropertyExpensesTab({
  detail,
  perms,
  expenses,
  categories,
  properties,
  legalEntities,
}: TabProps & {
  expenses: ReadonlyArray<ExpenseListItem>;
  categories: ReadonlyArray<ExpenseCategoryOption>;
  properties: ReadonlyArray<ExpensePropertyOption>;
  legalEntities: ReadonlyArray<LegalEntityOption>;
}) {
  const [formMode, setFormMode] = useState<"create" | "edit" | null>(null);
  const [formInitial, setFormInitial] = useState<ExpenseListItem | null>(null);

  const total = expenses.reduce((s, e) => s + e.amount, 0);
  const pending = expenses.filter((e) => !e.isPaid).reduce((s, e) => s + e.amount, 0);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <CardTitle className="text-sm">Egresos del inmueble · {detail.year}</CardTitle>
          <p className="text-xs text-muted-foreground">
            Total {formatMXN(total, 2)}
            {pending > 0 ? ` · por pagar ${formatMXN(pending, 2)}` : ""}
            {" · "}El predial se lleva en su pestaña
          </p>
        </div>
        {perms.createExpense ? (
          <Button
            size="sm"
            onClick={() => {
              setFormInitial(null);
              setFormMode("create");
            }}
          >
            <Plus className="size-4" />
            Registrar egreso
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="p-0">
        {expenses.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-muted-foreground">
            No hay egresos ligados a este inmueble en {detail.year}.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fecha</TableHead>
                  <TableHead>Categoría</TableHead>
                  <TableHead>Descripción</TableHead>
                  <TableHead>Razón social</TableHead>
                  <TableHead>Proveedor</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead className="text-right">Monto</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {expenses.map((e) => (
                  <TableRow
                    key={e.id}
                    onClick={
                      perms.updateExpense
                        ? () => {
                            setFormInitial(e);
                            setFormMode("edit");
                          }
                        : undefined
                    }
                    className={perms.updateExpense ? "cursor-pointer" : undefined}
                  >
                    <TableCell className="tabular-nums">{formatDate(e.expenseDate)}</TableCell>
                    <TableCell>{e.category.name}</TableCell>
                    <TableCell className="max-w-[280px]">
                      <p className="line-clamp-2">{e.description}</p>
                      {e.notes?.includes("[maintenance:") ? (
                        <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                          <FileText className="size-3" />
                          Generado desde mantenimiento
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell>{e.legalEntity.code}</TableCell>
                    <TableCell className="text-muted-foreground">{e.vendor ?? "—"}</TableCell>
                    <TableCell>
                      {e.isPaid ? (
                        <Badge variant="secondary">Pagado</Badge>
                      ) : (
                        <Badge variant="outline" className="border-amber-300 text-amber-700">
                          Por pagar
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-medium">
                      {formatMXN(e.amount, 2)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      <ExpenseFormDialog
        mode={formMode}
        initial={formInitial}
        legalEntities={legalEntities}
        categories={categories}
        properties={properties}
        defaultLegalEntityId={detail.property.managerEntity.id}
        defaultPropertyId={detail.property.id}
        onClose={() => {
          setFormMode(null);
          setFormInitial(null);
        }}
      />
    </Card>
  );
}

// ============================================================================

export function SegmentedFilter<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: ReadonlyArray<{ value: T; label: string }>;
}) {
  return (
    <div className="flex items-center gap-1 rounded-full bg-muted p-1 text-xs">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded-full px-3 py-1 font-medium transition-colors",
            value === o.value ? "bg-background shadow-sm" : "text-muted-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
