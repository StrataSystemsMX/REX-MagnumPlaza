"use client";

import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { UndoChangeButton } from "@/components/historial/UndoChangeButton";
import { auditCategoryLabel, categoryOf } from "@/shared/audit/categories";
import { describeAuditDetail } from "@/shared/audit/describe";
import { auditActionLabel } from "@/shared/i18n/enums";
import { capitalizeFirst } from "@/shared/utils";
import type { AuditLogEntry } from "@/server/services/audit";
import type { AuditAction } from "@/generated/prisma/enums";

const DATETIME = new Intl.DateTimeFormat("es-MX", {
  dateStyle: "medium",
  timeStyle: "short",
});

/** Color por acción para el badge (verde=creó, ámbar=modificó, rojo=eliminó, azul=restauró). */
function actionBadgeClass(action: AuditAction): string {
  switch (action) {
    case "CREATE":
      return "bg-green-500/12 text-green-700 dark:bg-green-500/15 dark:text-green-300";
    case "UPDATE":
      return "bg-amber-500/15 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300";
    case "DELETE":
      return "bg-destructive/12 text-destructive";
    case "RESTORE":
      return "bg-blue-500/12 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300";
    default:
      return "bg-muted text-muted-foreground";
  }
}

interface Props {
  entries: ReadonlyArray<AuditLogEntry>;
  canUndo: boolean;
  emptyText?: string;
}

/** Tabla de movimientos de auditoría (Historial global y ficha del inmueble). */
export function AuditEntriesTable({ entries, canUndo, emptyText = "Sin movimientos registrados." }: Props) {
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      {/* table-fixed + colgroup: las columnas no se reacomodan al filtrar. */}
      <Table className="table-fixed">
        <colgroup>
          <col className="w-44" />
          <col className="w-40" />
          <col className="w-36" />
          <col className="w-28" />
          <col />
          <col className="w-28" />
        </colgroup>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Fecha
            </TableHead>
            <TableHead className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Usuario
            </TableHead>
            <TableHead className="text-center text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Área
            </TableHead>
            <TableHead className="text-center text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Acción
            </TableHead>
            <TableHead className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Detalle
            </TableHead>
            <TableHead className="text-right text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Acciones
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {entries.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={6}
                className="py-12 text-center text-sm text-muted-foreground"
              >
                {emptyText}
              </TableCell>
            </TableRow>
          ) : (
            entries.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="whitespace-nowrap text-xs tabular-nums">
                  {capitalizeFirst(DATETIME.format(new Date(e.createdAt)))}
                </TableCell>
                <TableCell className="text-sm">
                  {e.user?.name ?? e.user?.email ?? "Sistema"}
                </TableCell>
                <TableCell className="text-center">
                  <Badge variant="outline">
                    {auditCategoryLabel(categoryOf(e.entityType))}
                  </Badge>
                </TableCell>
                <TableCell className="text-center">
                  <Badge variant="secondary" className={actionBadgeClass(e.action)}>
                    {auditActionLabel(e.action)}
                  </Badge>
                </TableCell>
                <TableCell
                  className="text-sm text-muted-foreground"
                  // El JSON crudo queda disponible al pasar el cursor, por si se
                  // necesita el detalle exacto para una revisión.
                  title={e.changes ? JSON.stringify(e.changes) : undefined}
                >
                  {describeAuditDetail({
                    action: e.action,
                    entityType: e.entityType,
                    changes: e.changes,
                  })}
                </TableCell>
                <TableCell className="text-right">
                  <UndoChangeButton entry={e} canUndo={canUndo} />
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
