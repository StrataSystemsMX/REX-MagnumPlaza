"use client";

import { ExternalLink, FileText, Loader2, Mail, Phone, RotateCw, Trash2, Upload } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { SendNotificationDialog } from "@/components/collections/SendNotificationDialog";
import { AuditEntriesTable } from "@/components/historial/AuditEntriesTable";
import { levelFromStatus } from "@/components/lessees/OverdueNoticesPanel";
import { NotificationLogTable } from "@/components/lessees/NotificationLogTable";
import { RentStatusBadge } from "@/components/shared/RentStatusBadge";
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AuditLogEntry } from "@/server/services/audit";
import type { NotificationLogRow } from "@/server/services/notifications-queries";
import {
  actionDeletePropertyDocument,
  actionUploadPropertyDocument,
} from "@/server/services/property-documents";
import type {
  PropertyDirectoryRow,
  PropertyGeneralDocument,
} from "@/server/services/property-extras-queries";
import { actionGetPropertyHistory } from "@/server/services/property-history-actions";
import type { PropertyDetailContract, PropertyDetailRent } from "@/server/services/property-detail-queries";
import { formatMXN } from "@/shared/format-currency";
import { formatDate, formatPeriodShort } from "@/shared/format-date";
import { communicationChannelLabel } from "@/shared/i18n/enums";
import {
  ALLOWED_MAINTENANCE_DOCUMENT_MIME_TYPES,
  MAX_MAINTENANCE_DOCUMENT_SIZE_BYTES,
} from "@/shared/validators/document";
import { cn } from "@/shared/utils";

// ============================================================================
// Directorio de inquilinos
// ============================================================================

export function PropertyDirectoryTab({
  directory,
  overdueByLessee,
  isPlaza,
}: {
  directory: ReadonlyArray<PropertyDirectoryRow>;
  overdueByLessee: Readonly<Record<string, number>>;
  isPlaza: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const currentCount = directory.filter((d) => d.isCurrent).length;
  const visible = showAll ? directory : directory.filter((d) => d.isCurrent);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-full bg-muted p-1 text-xs">
          {([false, true] as const).map((all) => (
            <button
              key={String(all)}
              type="button"
              onClick={() => setShowAll(all)}
              className={cn(
                "rounded-full px-3 py-1 font-medium transition-colors",
                showAll === all ? "bg-background shadow-sm" : "text-muted-foreground",
              )}
            >
              {all ? `Todos, incluso anteriores (${directory.length})` : `Actuales (${currentCount})`}
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {visible.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-muted-foreground">
            {showAll ? "Este inmueble no ha tenido inquilinos." : "No hay inquilinos con contrato vigente."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Inquilino</TableHead>
                  <TableHead>{isPlaza ? "Locales" : "Inmueble"}</TableHead>
                  <TableHead>RFC</TableHead>
                  <TableHead>Contacto</TableHead>
                  <TableHead className="text-center">Canal</TableHead>
                  <TableHead className="text-center">Estado</TableHead>
                  <TableHead className="text-right">Adeudo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((d) => {
                  const overdue = overdueByLessee[d.lesseeId] ?? 0;
                  return (
                    <TableRow key={d.lesseeId}>
                      <TableCell>
                        <Link href={`/lessees/${d.lesseeId}`} className="font-medium hover:underline">
                          {d.legalName}
                        </Link>
                        {d.contactName ? (
                          <p className="text-xs text-muted-foreground">{d.contactName}</p>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-sm">{d.units.join(", ") || "—"}</TableCell>
                      <TableCell className="font-mono text-xs">{d.rfc ?? "—"}</TableCell>
                      <TableCell className="space-y-0.5 text-xs">
                        {d.phone ? (
                          <a href={`tel:${d.phone}`} className="flex items-center gap-1 hover:underline">
                            <Phone className="size-3" />
                            {d.phone}
                          </a>
                        ) : null}
                        {d.whatsapp && d.whatsapp !== d.phone ? (
                          <p className="text-muted-foreground">WhatsApp {d.whatsapp}</p>
                        ) : null}
                        {d.email ? (
                          <a
                            href={`mailto:${d.email}`}
                            className="flex items-center gap-1 text-muted-foreground hover:underline"
                          >
                            <Mail className="size-3" />
                            {d.email}
                          </a>
                        ) : null}
                        {!d.phone && !d.whatsapp && !d.email ? (
                          <span className="text-muted-foreground">Sin datos de contacto</span>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-center text-xs">
                        {communicationChannelLabel(d.preferredChannel)}
                      </TableCell>
                      <TableCell className="text-center">
                        {d.isCurrent ? (
                          <Badge variant="secondary">Vigente</Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            Anterior · salió {formatDate(d.lastEndDate)}
                          </span>
                        )}
                      </TableCell>
                      <TableCell
                        className={cn("text-right tabular-nums", overdue > 0 && "text-destructive")}
                      >
                        {overdue > 0 ? formatMXN(overdue) : "—"}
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
// Avisos a inquilinos
// ============================================================================

/** Escalón de cobranza para elegir qué renta define el aviso. */
function severity(status: PropertyDetailRent["status"]): number {
  switch (status) {
    case "OVERDUE_3M":
      return 4;
    case "OVERDUE_2M":
      return 3;
    case "OVERDUE_1M":
      return 2;
    default:
      return 1;
  }
}

export function PropertyNoticesTab({
  overdueRents,
  contracts,
  directory,
  notifications,
  lesseeNames,
  canSend,
}: {
  overdueRents: ReadonlyArray<PropertyDetailRent>;
  contracts: ReadonlyArray<PropertyDetailContract>;
  directory: ReadonlyArray<PropertyDirectoryRow>;
  notifications: ReadonlyArray<NotificationLogRow>;
  lesseeNames: Readonly<Record<string, string>>;
  canSend: boolean;
}) {
  // Una fila por inquilino: saldo total, su renta más vieja ("Desde") y el
  // aviso sobre la de mayor escalón, que define el tono del recordatorio.
  const groups = useMemo(() => {
    const lesseeByContract = new Map(contracts.map((c) => [c.id, c.lesseeId]));
    const contactByLessee = new Map(directory.map((d) => [d.lesseeId, d]));
    const byKey = new Map<
      string,
      {
        key: string;
        lesseeName: string;
        contact: PropertyDirectoryRow | undefined;
        units: string[];
        count: number;
        balance: number;
        oldest: PropertyDetailRent;
        worst: PropertyDetailRent;
      }
    >();
    for (const r of overdueRents) {
      const lesseeId = lesseeByContract.get(r.contractId);
      const key = lesseeId ?? r.lesseeName;
      const g = byKey.get(key);
      if (!g) {
        byKey.set(key, {
          key,
          lesseeName: r.lesseeName,
          contact: lesseeId ? contactByLessee.get(lesseeId) : undefined,
          units: [r.unitLabel],
          count: 1,
          balance: r.balance,
          oldest: r,
          worst: r,
        });
      } else {
        g.count += 1;
        g.balance += r.balance;
        if (!g.units.includes(r.unitLabel)) g.units.push(r.unitLabel);
        if (r.period.getTime() < g.oldest.period.getTime()) g.oldest = r;
        const rank = severity(r.status);
        const worstRank = severity(g.worst.status);
        if (rank > worstRank || (rank === worstRank && r.period < g.worst.period)) g.worst = r;
      }
    }
    return Array.from(byKey.values()).sort((a, b) => b.balance - a.balance);
  }, [overdueRents, contracts, directory]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">
            Inquilinos con rentas vencidas ({groups.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {groups.length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">
              No hay rentas vencidas: nadie necesita aviso de cobranza.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Inquilino</TableHead>
                    <TableHead>Espacio</TableHead>
                    <TableHead className="text-right">Rentas vencidas</TableHead>
                    <TableHead className="text-center">Desde</TableHead>
                    <TableHead className="text-right">Saldo</TableHead>
                    <TableHead className="text-center">Escalón</TableHead>
                    <TableHead className="w-0" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {groups.map((g) => (
                    <TableRow key={g.key}>
                      <TableCell className="font-medium">{g.lesseeName}</TableCell>
                      <TableCell>{g.units.join(", ")}</TableCell>
                      <TableCell className="text-right tabular-nums">{g.count}</TableCell>
                      <TableCell className="text-center text-xs">
                        {formatPeriodShort(g.oldest.period)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-destructive">
                        {formatMXN(g.balance)}
                      </TableCell>
                      <TableCell className="text-center">
                        <RentStatusBadge status={g.worst.status} className="text-[11px]" />
                      </TableCell>
                      <TableCell>
                        {canSend && g.contact ? (
                          <SendNotificationDialog
                            rentId={g.worst.id}
                            level={levelFromStatus(g.worst.status)}
                            lessee={{
                              legalName: g.contact.legalName,
                              whatsapp: g.contact.whatsapp,
                              email: g.contact.email,
                              preferredChannel: g.contact.preferredChannel,
                            }}
                          />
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

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Avisos enviados</h3>
        <NotificationLogTable logs={notifications} recipientNames={lesseeNames} />
        {notifications.length >= 50 ? (
          <p className="text-xs text-muted-foreground">
            Se muestran los 50 más recientes. El resto está en la ficha de cada inquilino.
          </p>
        ) : null}
      </section>
    </div>
  );
}

// ============================================================================
// Historial de cambios (se pide al abrir la pestaña)
// ============================================================================

type HistoryState =
  | { status: "loading" }
  | { status: "ready"; entries: AuditLogEntry[] }
  | { status: "error"; message: string };

export function PropertyHistoryTab({ propertyId }: { propertyId: string }) {
  const [state, setState] = useState<HistoryState>({ status: "loading" });

  const load = useCallback(() => {
    actionGetPropertyHistory(propertyId)
      .then((entries) => setState({ status: "ready", entries }))
      .catch((e: unknown) =>
        setState({
          status: "error",
          message: e instanceof Error ? e.message : "No se pudo cargar el historial.",
        }),
      );
  }, [propertyId]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Últimos 100 movimientos del inmueble, sus locales, contratos, pagos, egresos, prediales,
          mantenimientos, fianzas, obras y documentos.
        </p>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={state.status === "loading"}
            onClick={() => {
              setState({ status: "loading" });
              load();
            }}
          >
            <RotateCw className={cn("size-4", state.status === "loading" && "animate-spin")} />
            Actualizar
          </Button>
          <Button variant="ghost" size="sm" render={<Link href="/historial" />}>
            Historial completo
            <ExternalLink className="size-3.5" />
          </Button>
        </div>
      </div>
      {state.status === "loading" ? (
        <div className="flex items-center gap-2 rounded-lg border bg-card p-8 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Cargando historial…
        </div>
      ) : state.status === "error" ? (
        <div className="rounded-lg border bg-card p-8 text-sm text-destructive">{state.message}</div>
      ) : (
        <AuditEntriesTable
          entries={state.entries}
          canUndo
          emptyText="Sin movimientos registrados para este inmueble."
        />
      )}
    </div>
  );
}

// ============================================================================
// Documentos generales del inmueble (escritura, planos, licencias…)
// ============================================================================

const MAX_DOC_MB = MAX_MAINTENANCE_DOCUMENT_SIZE_BYTES / 1024 / 1024;
const ACCEPT = (ALLOWED_MAINTENANCE_DOCUMENT_MIME_TYPES as readonly string[]).join(",");

export function PropertyGeneralDocsCard({
  propertyId,
  documents,
  canManage,
}: {
  propertyId: string;
  documents: ReadonlyArray<PropertyGeneralDocument>;
  canManage: boolean;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [toDelete, setToDelete] = useState<PropertyGeneralDocument | null>(null);
  const [pending, startTransition] = useTransition();

  function resetUpload() {
    setNotes("");
    setFile(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  function upload() {
    if (!file) return toast.error("Elige un archivo.");
    if (file.size > MAX_MAINTENANCE_DOCUMENT_SIZE_BYTES) {
      return toast.error(`El archivo no debe pesar más de ${MAX_DOC_MB} MB.`);
    }
    const fd = new FormData();
    fd.set("propertyId", propertyId);
    fd.set("notes", notes.trim());
    fd.set("file", file);
    startTransition(async () => {
      try {
        await actionUploadPropertyDocument(fd);
        toast.success("Documento subido.");
        setUploadOpen(false);
        resetUpload();
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo subir el documento.");
      }
    });
  }

  function confirmDelete() {
    if (!toDelete) return;
    const id = toDelete.id;
    startTransition(async () => {
      try {
        await actionDeletePropertyDocument({ documentId: id });
        toast.success("Documento eliminado.");
        setToDelete(null);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo eliminar.");
      }
    });
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-sm">Documentos del inmueble ({documents.length})</CardTitle>
        {canManage ? (
          <Button size="sm" variant="outline" onClick={() => setUploadOpen(true)}>
            <Upload className="size-4" />
            Subir documento
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="p-0">
        {documents.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-muted-foreground">
            Escrituras, planos, licencias, avalúos o cualquier archivo del inmueble. PDF o imagen, hasta{" "}
            {MAX_DOC_MB} MB.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Documento</TableHead>
                  <TableHead>Descripción</TableHead>
                  <TableHead className="text-center">Subido</TableHead>
                  <TableHead className="w-0" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {documents.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell>
                      <a
                        href={d.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2 font-medium hover:underline"
                      >
                        <FileText className="size-4 shrink-0 text-muted-foreground" />
                        <span className="truncate">{d.filename}</span>
                      </a>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{d.notes ?? "—"}</TableCell>
                    <TableCell className="text-center text-xs text-muted-foreground">
                      {formatDate(d.createdAt)}
                    </TableCell>
                    <TableCell>
                      {canManage ? (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Eliminar documento"
                          title="Eliminar documento"
                          onClick={() => setToDelete(d)}
                        >
                          <Trash2 className="size-4" />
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

      <Dialog
        open={uploadOpen}
        onOpenChange={(o) => {
          if (pending) return;
          setUploadOpen(o);
          if (!o) resetUpload();
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Subir documento del inmueble</DialogTitle>
            <DialogDescription>PDF o imagen (JPG, PNG, WebP), hasta {MAX_DOC_MB} MB.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="doc-notes">Descripción</Label>
              <Input
                id="doc-notes"
                placeholder="Escritura, plano, licencia de uso de suelo…"
                maxLength={200}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="doc-file">Archivo</Label>
              <Input
                id="doc-file"
                ref={fileRef}
                type="file"
                accept={ACCEPT}
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={upload} disabled={pending || !file}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
              Subir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={toDelete !== null} onOpenChange={(o) => !o && !pending && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar documento?</AlertDialogTitle>
            <AlertDialogDescription>
              Se borrará &quot;{toDelete?.filename}&quot; del inmueble. Esta acción no se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={pending} onClick={confirmDelete}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : null}
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
