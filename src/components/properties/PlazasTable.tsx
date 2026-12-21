"use client";

import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ImageOff,
  LayoutGrid,
  List,
  Plus,
  Search,
} from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Fragment, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { PropertyForm } from "@/components/forms/PropertyForm";
import {
  UNIT_GRID_COLS,
  UnitCard,
  UnitRow,
} from "@/components/properties/UnitCard";
import { NewUnitDialog } from "@/components/properties/NewUnitDialog";
import { usePropertiesViewMode } from "@/hooks/use-properties-view-mode";
import type { PropertiesViewMode } from "@/shared/properties-view-mode";
import type {
  LegalEntityOption,
  PropertyListItem,
} from "@/server/services/properties-queries";

interface PlazasTableProps {
  plazas: ReadonlyArray<PropertyListItem>;
  legalEntities: ReadonlyArray<LegalEntityOption>;
  initialView: PropertiesViewMode;
}

export function PlazasTable({ plazas, legalEntities, initialView }: PlazasTableProps) {
  const router = useRouter();
  const [createOpen, setCreateOpen] = useState(false);
  const [view, setView] = usePropertiesViewMode(initialView);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return plazas;
    return plazas.filter((p) => {
      const unitFields = p.units.map((u) => `${u.code} ${u.name ?? ""}`).join(" ");
      const hay = `${p.name} ${p.address ?? ""} ${unitFields}`;
      return hay.toLowerCase().includes(q);
    });
  }, [plazas, search]);

  function toggleExpanded(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar plaza, dirección o local..."
              className="pl-8"
            />
          </div>
          <div className="flex items-center rounded-lg border bg-background p-0.5">
            <Button
              variant={view === "cards" ? "secondary" : "ghost"}
              size="icon-sm"
              onClick={() => setView("cards")}
              aria-label="Vista de cards"
              aria-pressed={view === "cards"}
            >
              <LayoutGrid className="size-4" />
            </Button>
            <Button
              variant={view === "table" ? "secondary" : "ghost"}
              size="icon-sm"
              onClick={() => setView("table")}
              aria-label="Vista de tabla"
              aria-pressed={view === "table"}
            >
              <List className="size-4" />
            </Button>
          </div>
        </div>

        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger render={<Button />}>
            <Plus className="size-4" />
            Registrar plaza
          </DialogTrigger>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>Registrar plaza comercial</DialogTitle>
              <DialogDescription>
                Captura los datos de la plaza. Los locales se agregan después en el detalle.
              </DialogDescription>
            </DialogHeader>
            <PropertyForm
              legalEntities={legalEntities}
              lockedType="PLAZA_COMERCIAL"
              onSuccess={() => {
                setCreateOpen(false);
                router.refresh();
              }}
              submitLabel="Crear plaza"
            />
          </DialogContent>
        </Dialog>
      </div>

      {plazas.length === 0 ? (
        <div className="rounded-md border bg-card p-12 text-center text-sm text-muted-foreground">
          No hay plazas activas.
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-md border bg-card p-12 text-center text-sm text-muted-foreground">
          No hay plazas que coincidan con &ldquo;{search}&rdquo;.
        </div>
      ) : view === "cards" ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[...filtered]
            .sort((a, b) => Number(expanded.has(b.id)) - Number(expanded.has(a.id)))
            .map((p) => (
              <PlazaCard
                key={p.id}
                plaza={p}
                isExpanded={expanded.has(p.id)}
                onToggle={() => toggleExpanded(p.id)}
                onDetail={() => router.push(`/plazas/${p.id}`)}
              />
            ))}
        </div>
      ) : (
        <PlazasTableView
          plazas={filtered}
          expanded={expanded}
          onToggle={toggleExpanded}
          onDetail={(p) => router.push(`/plazas/${p.id}`)}
        />
      )}

    </>
  );
}

function PlazaCard({
  plaza,
  isExpanded,
  onToggle,
  onDetail,
}: {
  plaza: PropertyListItem;
  isExpanded: boolean;
  onToggle: () => void;
  onDetail: () => void;
}) {
  const { coverPhotoUrl, name, address, ownerEntity, managerEntity, unitCounts } =
    plaza;
  const occupancyPct =
    unitCounts.total > 0 ? Math.round((unitCounts.rented / unitCounts.total) * 100) : 0;
  const activeUnits = plaza.units.filter((u) => u.isActive);

  return (
    <Card
      className={`group flex h-full flex-col overflow-hidden p-0 transition-shadow ${
        isExpanded
          ? "sm:col-span-2 lg:col-span-3 xl:col-span-4 shadow-lg ring-2 ring-primary/30"
          : ""
      }`}
    >
      <div className={isExpanded ? "flex flex-col gap-0 sm:flex-row" : ""}>
        <button
          type="button"
          onClick={onDetail}
          aria-label={`Ver detalle de ${name}`}
          className={`block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            isExpanded ? "sm:w-1/3 sm:max-w-sm" : ""
          }`}
        >
          <div className="relative aspect-[4/3] w-full overflow-hidden bg-muted">
            {coverPhotoUrl ? (
              <>
                <Image
                  src={coverPhotoUrl}
                  alt=""
                  aria-hidden
                  fill
                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                  className="scale-110 object-cover blur-xl"
                  loading="lazy"
                />
                <div className="absolute inset-0 bg-background/30" />
                <Image
                  src={coverPhotoUrl}
                  alt={name}
                  fill
                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                  className="object-contain transition-transform group-hover:scale-105"
                  loading="lazy"
                />
              </>
            ) : (
              <div className="flex h-full items-center justify-center text-muted-foreground">
                <ImageOff className="size-8" />
              </div>
            )}
          </div>
        </button>
        <CardContent className="flex flex-1 flex-col gap-2 p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Button
                variant={isExpanded ? "secondary" : "outline"}
                size="sm"
                onClick={onToggle}
                aria-label={isExpanded ? "Colapsar locales" : "Ver locales"}
                aria-expanded={isExpanded}
                className={`shrink-0 gap-1 ${
                  isExpanded ? "" : "border-primary/50 text-primary hover:bg-primary/10"
                }`}
              >
                {isExpanded ? (
                  <ChevronDown className="size-4" />
                ) : (
                  <ChevronRight className="size-4" />
                )}
                <span className="text-xs font-medium">
                  {isExpanded ? "Cerrar" : `Locales (${unitCounts.total})`}
                </span>
              </Button>
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={onDetail}
                  className="block w-full truncate text-left text-sm font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {name}
                </button>
                {address ? (
                  <p className="line-clamp-1 text-[11px] text-muted-foreground">{address}</p>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
            <span>
              Dueña <span className="font-medium text-foreground">{ownerEntity.code}</span>
            </span>
            <span aria-hidden>·</span>
            <span>
              Administra{" "}
              <span className="font-medium text-foreground">{managerEntity.code}</span>
            </span>
          </div>

          <div className="mt-auto space-y-1.5 border-t pt-2">
            <div className="flex items-baseline justify-between text-sm">
              <span className="font-medium tabular-nums">
                {unitCounts.rented}
                <span className="text-muted-foreground"> / {unitCounts.total} ocupados</span>
              </span>
              <span className="text-xs tabular-nums text-muted-foreground">
                {occupancyPct}%
              </span>
            </div>
            <div
              className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-valuenow={occupancyPct}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="h-full rounded-full bg-primary transition-[width]"
                style={{ width: `${occupancyPct}%` }}
              />
            </div>
            {unitCounts.available > 0 ? (
              <p className="text-xs text-muted-foreground">
                {unitCounts.available} disponible
                {unitCounts.available === 1 ? "" : "s"}
              </p>
            ) : null}
          </div>
        </CardContent>
      </div>

      {isExpanded ? (
        <>
          <div className="flex items-center justify-between gap-2 border-t bg-muted/30 px-4 py-2">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Locales de {name}
            </span>
            <NewUnitDialog propertyId={plaza.id} propertyName={name} size="xs" />
          </div>
          <div className="bg-muted/30 p-4">
            {activeUnits.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Esta plaza aún no tiene locales activos.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {activeUnits
                  .filter((u) => !u.parentUnitId)
                  .map((u) => (
                    <UnitCard
                      key={u.id}
                      unit={u}
                      propertyId={plaza.id}
                      siblings={activeUnits.map((s) => ({
                        id: s.id,
                        code: s.code,
                        name: s.name,
                        parentUnitId: s.parentUnitId ?? null,
                      }))}
                    />
                  ))}
              </div>
            )}
          </div>
          <div className="flex items-center justify-between gap-2 border-t bg-muted/50 px-4 py-2.5">
            <span className="text-xs text-muted-foreground">
              Fin de los locales de{" "}
              <span className="font-medium text-foreground">{name}</span>
            </span>
            <Button variant="ghost" size="sm" onClick={onToggle} className="gap-1">
              <ChevronUp className="size-4" />
              Cerrar
            </Button>
          </div>
        </>
      ) : null}
    </Card>
  );
}

const PLAZA_GRID_COLS =
  "40px minmax(150px, 2fr) minmax(60px, 0.9fr) minmax(60px, 0.9fr) minmax(50px, 0.8fr) minmax(70px, 0.7fr)";

function PlazasTableView({
  plazas,
  expanded,
  onToggle,
  onDetail,
}: {
  plazas: ReadonlyArray<PropertyListItem>;
  expanded: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onDetail: (p: PropertyListItem) => void;
}) {
  return (
    <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
      <div className="overflow-x-auto">
      <div role="table" aria-label="Plazas" className="min-w-[430px]">
        <div
          role="row"
          className="grid items-center border-b bg-muted/30 text-xs font-medium uppercase text-muted-foreground"
          style={{ gridTemplateColumns: PLAZA_GRID_COLS }}
        >
          <div role="columnheader" aria-label="Expandir" />
          <div role="columnheader" className="px-3 py-2.5">
            Nombre
          </div>
          <div role="columnheader" className="px-3 py-2.5">
            Dueña
          </div>
          <div role="columnheader" className="px-3 py-2.5">
            Administra
          </div>
          <div role="columnheader" className="px-3 py-2.5">
            Locales
          </div>
          <div role="columnheader" className="px-3 py-2.5 text-right">
            Ocupación
          </div>
        </div>
        {plazas.map((p) => {
          const occ =
            p.unitCounts.total > 0
              ? Math.round((p.unitCounts.rented / p.unitCounts.total) * 100)
              : 0;
          const isExpanded = expanded.has(p.id);
          const activeUnits = p.units.filter((u) => u.isActive);
          return (
            <Fragment key={p.id}>
              <div
                role="button"
                tabIndex={0}
                onClick={() => onDetail(p)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onDetail(p);
                  }
                }}
                aria-label={`Ver detalle de ${p.name}`}
                className="grid cursor-pointer items-center border-b text-sm transition-colors last:border-b-0 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset"
                style={{ gridTemplateColumns: PLAZA_GRID_COLS }}
                data-state={isExpanded ? "expanded" : undefined}
              >
                <div role="cell" className="flex justify-center">
                  <Button
                    variant={isExpanded ? "secondary" : "outline"}
                    size="icon-sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggle(p.id);
                    }}
                    aria-label={isExpanded ? "Colapsar locales" : "Ver locales"}
                    aria-expanded={isExpanded}
                    className={
                      isExpanded
                        ? ""
                        : "border-primary/50 text-primary hover:bg-primary/10"
                    }
                  >
                    {isExpanded ? (
                      <ChevronDown className="size-4" />
                    ) : (
                      <ChevronRight className="size-4" />
                    )}
                  </Button>
                </div>
                <div role="cell" className="min-w-0 px-3 py-2.5">
                  <p className="truncate font-medium">{p.name}</p>
                  {p.address ? (
                    <p className="truncate text-xs text-muted-foreground">
                      {p.address}
                    </p>
                  ) : null}
                </div>
                <div role="cell" className="truncate px-3 py-2.5">
                  {p.ownerEntity.code}
                </div>
                <div role="cell" className="truncate px-3 py-2.5">
                  {p.managerEntity.code}
                </div>
                <div
                  role="cell"
                  className="px-3 py-2.5 font-mono tabular-nums"
                >
                  <span className="font-semibold">{p.unitCounts.rented}</span>
                  <span className="text-muted-foreground">
                    {" "}
                    / {p.unitCounts.total}
                  </span>
                </div>
                <div
                  role="cell"
                  className="px-3 py-2.5 text-right font-mono tabular-nums"
                >
                  {occ}%
                </div>
              </div>
              {isExpanded ? (
                <div className="border-b bg-muted/30 px-4 py-3 last:border-b-0">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                      Locales de {p.name}
                    </span>
                    <NewUnitDialog propertyId={p.id} propertyName={p.name} size="xs" />
                  </div>
                  {activeUnits.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      Esta plaza aún no tiene locales activos.
                    </p>
                  ) : (
                    <div className="overflow-hidden rounded-md border bg-card">
                      <div className="overflow-x-auto">
                      <div role="table" aria-label={`Locales de ${p.name}`} className="min-w-[350px]">
                        <div
                          role="row"
                          className="grid items-center border-b bg-muted/40 text-xs font-medium uppercase text-muted-foreground"
                          style={{ gridTemplateColumns: UNIT_GRID_COLS }}
                        >
                          <div role="columnheader" className="px-3 py-2">
                            Código
                          </div>
                          <div role="columnheader" className="px-3 py-2">
                            Estado
                          </div>
                          <div role="columnheader" className="px-3 py-2">
                            Inquilino
                          </div>
                          <div
                            role="columnheader"
                            className="px-3 py-2 text-right"
                          >
                            Renta
                          </div>
                        </div>
                        {activeUnits
                          .filter((u) => !u.parentUnitId)
                          .map((u) => (
                            <UnitRow
                              key={u.id}
                              unit={u}
                              propertyId={p.id}
                              siblings={activeUnits.map((s) => ({
                                id: s.id,
                                code: s.code,
                                name: s.name,
                                parentUnitId: s.parentUnitId ?? null,
                              }))}
                            />
                          ))}
                      </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : null}
            </Fragment>
          );
        })}
      </div>
      </div>
    </div>
  );
}
