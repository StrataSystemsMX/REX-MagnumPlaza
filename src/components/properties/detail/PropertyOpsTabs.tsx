"use client";

import { ExternalLink, FileText, Pencil, ShieldAlert, ShieldCheck, ShieldQuestion } from "lucide-react";
import { useMemo, useState } from "react";
import { EditMaintenanceDialog } from "@/components/maintenances/EditMaintenanceDialog";
import {
  MaintenanceResponsibilityBadge,
  MaintenanceStatusBadge,
  MaintenanceTypeBadge,
} from "@/components/maintenances/MaintenanceBadges";
import { NewMaintenanceDialog } from "@/components/maintenances/NewMaintenanceDialog";
import type { PropertyDetailPerms } from "@/components/properties/detail/PropertyDetailView";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { MaintenanceRow, PropertyForMaintenance } from "@/server/services/maintenances-queries";
import type { PropertyDetail } from "@/server/services/property-detail-queries";
import { formatMXN } from "@/shared/format-currency";
import { formatDate } from "@/shared/format-date";
import { documentTypeLabel } from "@/shared/i18n/enums";
import { cn } from "@/shared/utils";

interface TabProps {
  detail: PropertyDetail;
  perms: PropertyDetailPerms;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

// ============================================================================
// Mantenimiento
// ============================================================================

export function PropertyMaintenanceTab({
  detail,
  perms,
  maintenances,
  properties,
}: TabProps & {
  maintenances: ReadonlyArray<MaintenanceRow>;
  properties: ReadonlyArray<PropertyForMaintenance>;
}) {
  const [editing, setEditing] = useState<MaintenanceRow | null>(null);
  const thisProperty = useMemo(
    () => properties.filter((p) => p.id === detail.property.id),
    [properties, detail.property.id],
  );

  const ownerCost = maintenances
    .filter((m) => m.status === "COMPLETED" && m.responsibility !== "LESSEE")
    .reduce((s, m) => s + (m.cost ?? 0), 0);
  const open = maintenances.filter(
    (m) => m.status === "PLANNED" || m.status === "IN_PROGRESS" || m.status === "OVERDUE",
  ).length;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <CardTitle className="text-sm">Mantenimiento · {detail.year}</CardTitle>
          <p className="text-xs text-muted-foreground">
            {open} abiertos · costo a cargo del dueño {formatMXN(ownerCost, 2)} (se registra
            también como egreso)
          </p>
        </div>
        {perms.createMaintenance ? (
          <NewMaintenanceDialog
            properties={[...thisProperty]}
            defaultPropertyId={detail.property.id}
          />
        ) : null}
      </CardHeader>
      <CardContent className="p-0">
        {maintenances.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-muted-foreground">
            No hay mantenimientos registrados en {detail.year}.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Trabajo</TableHead>
                  {detail.property.isPlaza ? <TableHead>Local</TableHead> : null}
                  <TableHead>Tipo</TableHead>
                  <TableHead>Responsable</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead>Fecha</TableHead>
                  <TableHead className="text-right">Costo</TableHead>
                  <TableHead>Proveedor</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {maintenances.map((m) => {
                  const date = m.completedDate ?? m.scheduledDate;
                  return (
                    <TableRow
                      key={m.id}
                      onClick={perms.updateMaintenance ? () => setEditing(m) : undefined}
                      className={perms.updateMaintenance ? "cursor-pointer" : undefined}
                    >
                      <TableCell>
                        <div className="max-w-[260px]">
                          <p className="font-medium leading-snug">{m.title}</p>
                          {m.description ? (
                            <p className="line-clamp-1 text-xs text-muted-foreground">
                              {m.description}
                            </p>
                          ) : null}
                        </div>
                      </TableCell>
                      {detail.property.isPlaza ? (
                        <TableCell>{m.unit?.code ?? <span className="text-muted-foreground">Áreas comunes</span>}</TableCell>
                      ) : null}
                      <TableCell>
                        <MaintenanceTypeBadge type={m.type} />
                      </TableCell>
                      <TableCell>
                        <MaintenanceResponsibilityBadge responsibility={m.responsibility} />
                      </TableCell>
                      <TableCell>
                        <MaintenanceStatusBadge status={m.status} />
                      </TableCell>
                      <TableCell className="tabular-nums text-sm text-muted-foreground">
                        {date ? formatDate(date) : "—"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {m.cost !== null ? formatMXN(m.cost, 2) : "—"}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{m.vendor ?? "—"}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      {perms.updateMaintenance ? (
        <EditMaintenanceDialog
          maintenance={editing}
          properties={[...thisProperty]}
          open={editing !== null}
          onOpenChange={(next) => {
            if (!next) setEditing(null);
          }}
        />
      ) : null}
    </Card>
  );
}

// ============================================================================
// Seguro y documentos
// ============================================================================

export function PropertyInsuranceDocsTab({
  detail,
  perms,
  onEditProperty,
}: TabProps & { onEditProperty: () => void }) {
  const { property, documents } = detail;
  const [today] = useState(() => {
    const now = new Date();
    return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  });

  const expires = property.insuranceExpiresAt;
  const daysLeft = expires ? Math.floor((expires.getTime() - today) / MS_PER_DAY) : null;
  const hasPolicy = Boolean(property.insuranceProvider || property.insurancePolicyNumber || expires);
  const state: "none" | "expired" | "soon" | "ok" = !hasPolicy
    ? "none"
    : daysLeft !== null && daysLeft < 0
      ? "expired"
      : daysLeft !== null && daysLeft <= 60
        ? "soon"
        : "ok";
  const Icon = state === "ok" ? ShieldCheck : state === "none" ? ShieldQuestion : ShieldAlert;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="text-sm">Seguro del inmueble</CardTitle>
          {perms.editProperty ? (
            <Button variant="ghost" size="xs" onClick={onEditProperty}>
              <Pencil className="size-3.5" />
              Editar
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-3">
          <div
            className={cn(
              "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium",
              state === "ok" && "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
              state === "soon" && "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
              state === "expired" && "bg-destructive/10 text-destructive",
              state === "none" && "bg-muted text-muted-foreground",
            )}
          >
            <Icon className="size-4" />
            {state === "none"
              ? "Sin póliza registrada"
              : state === "expired"
                ? `Vencido hace ${-(daysLeft ?? 0)} días`
                : state === "soon"
                  ? `Vence en ${daysLeft} días`
                  : "Vigente"}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Aseguradora</dt>
            <dd>{property.insuranceProvider ?? "—"}</dd>
            <dt className="text-muted-foreground">Póliza</dt>
            <dd className="tabular-nums">{property.insurancePolicyNumber ?? "—"}</dd>
            <dt className="text-muted-foreground">Vencimiento</dt>
            <dd className="tabular-nums">{expires ? formatDate(expires) : "—"}</dd>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Documentos ({documents.length})</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {documents.length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">
              Aún no hay contratos firmados ni recibos de predial cargados. Se suben desde el
              detalle de cada contrato y desde &ldquo;Recibos&rdquo; en la pestaña Predial.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Archivo</TableHead>
                    <TableHead>Origen</TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead>Subido</TableHead>
                    <TableHead className="w-0" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {documents.map((d) => (
                    <TableRow key={d.id}>
                      <TableCell className="max-w-[240px]">
                        <span className="flex items-center gap-1.5 truncate">
                          <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                          <span className="truncate">{d.filename}</span>
                        </span>
                      </TableCell>
                      <TableCell className="text-sm">{d.source}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {documentTypeLabel(d.type)}
                      </TableCell>
                      <TableCell className="tabular-nums text-sm">{formatDate(d.createdAt)}</TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="xs"
                          render={<a href={d.url} target="_blank" rel="noopener noreferrer" />}
                        >
                          <ExternalLink className="size-3.5" />
                          Abrir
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
