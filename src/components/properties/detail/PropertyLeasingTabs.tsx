"use client";

import { ExternalLink, FilePlus2, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import type { PropertyDetailPerms } from "@/components/properties/detail/PropertyDetailView";
import { NewUnitDialog } from "@/components/properties/NewUnitDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { PropertyDetail } from "@/server/services/property-detail-queries";
import { formatMXN } from "@/shared/format-currency";
import { formatDate } from "@/shared/format-date";
import {
  contractStatusLabel,
  contractStatusVariant,
  unitStatusLabel,
  unitStatusVariant,
} from "@/shared/i18n/enums";
import { cn } from "@/shared/utils";

interface TabProps {
  detail: PropertyDetail;
  perms: PropertyDetailPerms;
}

// ============================================================================
// Locales
// ============================================================================

export function PropertyUnitsTab({ detail, perms }: TabProps) {
  const { property, units } = detail;
  const unitWord = property.isPlaza ? "Local" : "Espacio";

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-sm">
          {property.isPlaza ? "Locales" : "Espacio rentable"} ({units.length})
        </CardTitle>
        {perms.createUnit && property.isPlaza ? (
          <NewUnitDialog propertyId={property.id} propertyName={property.name} size="sm" />
        ) : null}
      </CardHeader>
      <CardContent className="p-0">
        {units.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-muted-foreground">
            {property.isPlaza
              ? "Aún no hay locales registrados en esta plaza."
              : "Este inmueble aún no tiene su espacio rentable; se crea al asignarle contrato."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{unitWord}</TableHead>
                  <TableHead>Inquilino</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead className="text-right">Renta mensual</TableHead>
                  <TableHead>Fin de contrato</TableHead>
                  <TableHead className="text-right">Adeudo</TableHead>
                  <TableHead className="text-right">Cobrado {detail.year}</TableHead>
                  <TableHead
                    className="text-right"
                    title="Cobrado − mantenimiento del local − su parte de los gastos comunes (egresos, predial y mantenimiento de áreas comunes, repartidos por m²)"
                  >
                    Neto {detail.year}
                  </TableHead>
                  <TableHead className="w-0" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {units.map((u) => {
                  const rent = u.contract?.monthlyAmount ?? u.estimatedRent;
                  return (
                    <TableRow key={u.id} className={cn(u.isGroupedChild && "text-muted-foreground")}>
                      <TableCell>
                        <Link href={`/properties/${u.id}`} className="font-medium hover:underline">
                          {u.label}
                        </Link>
                        {u.name && property.isPlaza ? (
                          <p className="text-xs text-muted-foreground">{u.name}</p>
                        ) : null}
                        {u.area ? (
                          <p className="text-xs text-muted-foreground tabular-nums">{u.area} m²</p>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        {u.contract ? (
                          <Link
                            href={`/lessees/${u.contract.lesseeId}`}
                            className="hover:underline"
                          >
                            {u.contract.lesseeName}
                          </Link>
                        ) : u.isGroupedChild ? (
                          <span className="text-xs">Agrupado con otro local</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={unitStatusVariant(u.status)}>{unitStatusLabel(u.status)}</Badge>
                        {u.contract?.status === "PENDING_RENEWAL" ? (
                          <p className="mt-1 text-[11px] text-amber-600">En renovación</p>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {rent !== null && rent !== undefined ? (
                          <>
                            {formatMXN(rent)}
                            {!u.contract ? (
                              <p className="text-[11px] text-muted-foreground">estimada</p>
                            ) : null}
                          </>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {u.contract ? formatDate(u.contract.endDate) : "—"}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "text-right tabular-nums",
                          u.overdueBalance > 0 ? "font-medium text-destructive" : "text-muted-foreground",
                        )}
                      >
                        {u.overdueBalance > 0 ? formatMXN(u.overdueBalance) : "—"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {u.yearIncome > 0 ? formatMXN(u.yearIncome) : "—"}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "text-right tabular-nums",
                          u.yearNet !== null && u.yearNet < 0 && "font-medium text-destructive",
                        )}
                      >
                        {u.yearNet === null
                          ? <span className="text-xs">En el principal</span>
                          : Math.abs(u.yearNet) < 0.005
                            ? "—"
                            : formatMXN(u.yearNet)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        {u.contract ? (
                          <Button
                            variant="ghost"
                            size="xs"
                            render={<Link href={`/contracts/${u.contract.id}`} />}
                          >
                            Contrato
                          </Button>
                        ) : perms.createContract && !u.isGroupedChild && (u.status === "DISPONIBLE" || u.status === "APARTADA") ? (
                          <Button
                            variant="outline"
                            size="xs"
                            render={<Link href={`/contracts?nuevo=1&unitId=${u.id}`} />}
                          >
                            <FilePlus2 className="size-3.5" />
                            Rentar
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
  );
}

// ============================================================================
// Contratos
// ============================================================================

type ContractFilter = "vigentes" | "todos";

export function PropertyContractsTab({ detail, perms }: TabProps) {
  const [filter, setFilter] = useState<ContractFilter>("vigentes");
  const { contracts, property } = detail;

  const visible = useMemo(
    () =>
      filter === "todos"
        ? contracts
        : contracts.filter(
            (c) => c.status === "ACTIVE" || c.status === "PENDING_RENEWAL" || c.status === "DRAFT",
          ),
    [contracts, filter],
  );
  const historyCount = contracts.length - visible.length;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-full bg-muted p-1 text-xs">
          {(["vigentes", "todos"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={cn(
                "rounded-full px-3 py-1 font-medium transition-colors",
                filter === f ? "bg-background shadow-sm" : "text-muted-foreground",
              )}
            >
              {f === "vigentes" ? "Vigentes y borradores" : `Historial completo (${contracts.length})`}
            </button>
          ))}
        </div>
        {perms.createContract ? (
          <Button size="sm" render={<Link href="/contracts?nuevo=1" />}>
            <FilePlus2 className="size-4" />
            Nuevo contrato
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="p-0">
        {visible.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-muted-foreground">
            {filter === "vigentes"
              ? `No hay contratos vigentes en ${property.name}.${historyCount > 0 ? " Revisa el historial completo." : ""}`
              : "Este inmueble no tiene contratos registrados."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{property.isPlaza ? "Local" : "Inmueble"}</TableHead>
                  <TableHead>Inquilino</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead>Vigencia</TableHead>
                  <TableHead className="text-right">Renta</TableHead>
                  <TableHead className="text-right">Depósito</TableHead>
                  <TableHead className="text-right">Adeudo</TableHead>
                  <TableHead className="w-0" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium">{c.unitLabel}</TableCell>
                    <TableCell>
                      <Link href={`/lessees/${c.lesseeId}`} className="hover:underline">
                        {c.lesseeName}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Badge variant={contractStatusVariant(c.status)}>
                        {contractStatusLabel(c.status)}
                      </Badge>
                      <ExpiryHint status={c.status} daysToEnd={c.daysToEnd} autoRenew={c.autoRenew} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap tabular-nums text-sm">
                      {formatDate(c.startDate)} → {formatDate(c.endDate)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatMXN(c.monthlyAmount)}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      {c.guaranteeAmount > 0 ? formatMXN(c.guaranteeAmount) : "—"}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "text-right tabular-nums",
                        c.overdueBalance > 0 ? "font-medium text-destructive" : "text-muted-foreground",
                      )}
                    >
                      {c.overdueBalance > 0 ? formatMXN(c.overdueBalance) : "—"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      <div className="flex justify-end gap-1">
                        {perms.updateContract && c.canRenew ? (
                          <Button
                            variant="outline"
                            size="xs"
                            render={<Link href={`/contracts/${c.id}?accion=renovar`} />}
                          >
                            <RotateCcw className="size-3.5" />
                            Renovar
                          </Button>
                        ) : null}
                        <Button
                          variant="ghost"
                          size="xs"
                          render={<Link href={`/contracts/${c.id}`} />}
                        >
                          <ExternalLink className="size-3.5" />
                          Ver
                        </Button>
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
  );
}

function ExpiryHint({
  status,
  daysToEnd,
  autoRenew,
}: {
  status: PropertyDetail["contracts"][number]["status"];
  daysToEnd: number;
  autoRenew: boolean;
}) {
  if (status === "PENDING_RENEWAL") {
    return (
      <p className="mt-1 text-[11px] text-amber-600">
        {daysToEnd < 0 ? `Venció hace ${-daysToEnd} días` : `Vence en ${daysToEnd} días`}
        {autoRenew ? " · renovación automática" : ""}
      </p>
    );
  }
  if (status === "ACTIVE" && daysToEnd >= 0 && daysToEnd <= 60) {
    return <p className="mt-1 text-[11px] text-amber-600">Vence en {daysToEnd} días</p>;
  }
  return null;
}
