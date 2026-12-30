"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Rectangle,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type BarShapeProps,
} from "recharts";
import { formatMXN, formatMXNCompact } from "@/shared/format-currency";
import { formatMonthLong, formatMonthShort } from "@/shared/format-date";
import { cn } from "@/shared/utils";

export interface CollectionsMonth {
  month: number;
  expected: number;
  collected: number;
}

interface Row {
  month: number;
  label: string;
  collected: number;
  pending: number;
  expected: number;
}

// Ranuras 1 y 2 de la paleta categórica validada (claro / oscuro): azul y naranja.
const PALETTE_VARS =
  "[--viz-collected:#257de0] [--viz-pending:#f47230] dark:[--viz-collected:#338ced] dark:[--viz-pending:#e76624]";

/** Rentas de cada mes apiladas: lo cobrado y lo que falta por cobrar. */
export function CollectionsByMonthChart({
  year,
  months,
  highlightMonth,
}: {
  year: number;
  months: ReadonlyArray<CollectionsMonth>;
  /** En vista mensual se resalta el mes elegido. */
  highlightMonth?: number;
}) {
  const rows: Row[] = months.map((m) => ({
    month: m.month,
    label: formatMonthShort(new Date(Date.UTC(year, m.month, 1))),
    collected: m.collected,
    pending: Math.max(m.expected - m.collected, 0),
    expected: m.expected,
  }));
  const dim = (month: number) => (highlightMonth === undefined || highlightMonth === month ? 1 : 0.35);

  // Data-end rounded: the top segment of each stack gets the 4px radius.
  const collectedShape = (props: BarShapeProps) => {
    const row = props.payload as Row | undefined;
    return (
      <Rectangle
        {...props}
        radius={row && row.pending > 0 ? 0 : [4, 4, 0, 0]}
        fillOpacity={row ? dim(row.month) : 1}
      />
    );
  };
  const pendingShape = (props: BarShapeProps) => {
    const row = props.payload as Row | undefined;
    return <Rectangle {...props} radius={[4, 4, 0, 0]} fillOpacity={row ? dim(row.month) : 1} />;
  };

  return (
    <div className={cn("flex h-full flex-col gap-3", PALETTE_VARS)}>
      <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
        <LegendSwatch colorVar="--viz-collected" label="Cobrado" />
        <LegendSwatch colorVar="--viz-pending" label="Por cobrar" />
      </div>
      {/* Grows to fill the card when the side panel is taller. */}
      <div className="min-h-64 w-full flex-1">
        <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 600, height: 256 }}>
          <BarChart data={rows} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barCategoryGap="28%">
            <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.6} />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              fontSize={11}
              stroke="var(--muted-foreground)"
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={56}
              fontSize={11}
              stroke="var(--muted-foreground)"
              tickFormatter={(v: number) => formatMXNCompact(v)}
            />
            <Tooltip
              cursor={{ fill: "var(--muted)", opacity: 0.5 }}
              content={({ active, payload }) => (
                <ChartTooltip active={active} row={payload?.[0]?.payload as Row | undefined} />
              )}
            />
            <Bar
              dataKey="collected"
              stackId="rent"
              fill="var(--viz-collected)"
              stroke="var(--card)"
              strokeWidth={2}
              shape={collectedShape}
              isAnimationActive={false}
            />
            <Bar
              dataKey="pending"
              stackId="rent"
              fill="var(--viz-pending)"
              stroke="var(--card)"
              strokeWidth={2}
              shape={pendingShape}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Table view: the same numbers without relying on color. */}
      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Ver como tabla</summary>
        <table className="mt-2 w-full tabular-nums">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-1 text-left font-medium">Mes</th>
              <th className="py-1 text-right font-medium">Esperado</th>
              <th className="py-1 text-right font-medium">Cobrado</th>
              <th className="py-1 text-right font-medium">Por cobrar</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.month} className="border-t">
                <td className="py-1">{r.label}</td>
                <td className="py-1 text-right">{formatMXN(r.expected)}</td>
                <td className="py-1 text-right">{formatMXN(r.collected)}</td>
                <td className="py-1 text-right">{formatMXN(r.pending)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );

  function ChartTooltip({ active, row }: { active?: boolean; row: Row | undefined }) {
    if (!active || !row) return null;
    const pct = row.expected > 0 ? Math.round((row.collected / row.expected) * 100) : null;
    return (
      <div className="min-w-44 rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
        <p className="mb-1 font-medium">{formatMonthLong(new Date(Date.UTC(year, row.month, 1)))}</p>
        <TooltipLine colorVar="--viz-collected" label="Cobrado" value={formatMXN(row.collected)} />
        <TooltipLine colorVar="--viz-pending" label="Por cobrar" value={formatMXN(row.pending)} />
        <div className="mt-1 flex justify-between border-t pt-1 text-muted-foreground">
          <span>Esperado</span>
          <span className="tabular-nums">
            {formatMXN(row.expected)}
            {pct !== null ? ` · ${pct}%` : ""}
          </span>
        </div>
      </div>
    );
  }
}

function LegendSwatch({ colorVar, label }: { colorVar: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="size-2.5 rounded-sm" style={{ backgroundColor: `var(${colorVar})` }} aria-hidden />
      <span className="text-foreground">{label}</span>
    </span>
  );
}

function TooltipLine({ colorVar, label, value }: { colorVar: string; label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2 rounded-sm" style={{ backgroundColor: `var(${colorVar})` }} aria-hidden />
        {label}
      </span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
