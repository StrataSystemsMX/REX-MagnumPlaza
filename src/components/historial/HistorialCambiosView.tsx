"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HistorialFilters } from "@/components/historial/HistorialFilters";
import { AuditEntriesTable } from "@/components/historial/AuditEntriesTable";
import type { AuditLogPage } from "@/server/services/audit";

interface UserOption {
  id: string;
  name: string;
  email: string;
}

interface Props {
  data: AuditLogPage;
  users: ReadonlyArray<UserOption>;
  canUndo: boolean;
}

export function HistorialCambiosView({ data, users, canUndo }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { entries, page, pageCount, total } = data;

  function goToPage(p: number) {
    const params = new URLSearchParams(searchParams.toString());
    if (p <= 1) params.delete("page");
    else params.set("page", String(p));
    const qs = params.toString();
    router.replace(qs ? `?${qs}` : "?", { scroll: false });
  }

  return (
    <div className="space-y-6">
      {/* Filtros */}
      <HistorialFilters users={users} />

      {/* Tabla */}
      <AuditEntriesTable entries={entries} canUndo={canUndo} />

      {/* Paginación */}
      {total > 0 && (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span className="tabular-nums">
            {total} {total === 1 ? "movimiento" : "movimientos"}
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => goToPage(page - 1)}
              className="gap-1"
            >
              <ChevronLeft className="size-4" />
              Anterior
            </Button>
            <span className="tabular-nums">
              Página {page} de {pageCount}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= pageCount}
              onClick={() => goToPage(page + 1)}
              className="gap-1"
            >
              Siguiente
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
