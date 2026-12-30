import { describe, expect, it } from "vitest";
import {
  buildMonthGrid,
  dueStatus,
  monthGridRange,
  monthParam,
  parseMonthParam,
  shiftMonth,
  summarizePredial,
  type PredialPropertyInput,
} from "@/shared/calendar";

describe("parseMonthParam / monthParam / shiftMonth", () => {
  const now = new Date(Date.UTC(2026, 11, 30));

  it("lee YYYY-MM y cae al mes actual si es inválido", () => {
    expect(parseMonthParam("2026-04", now)).toEqual({ year: 2026, month: 3 });
    expect(parseMonthParam("2026-13", now)).toEqual({ year: 2026, month: 11 });
    expect(parseMonthParam("abc", now)).toEqual({ year: 2026, month: 11 });
    expect(parseMonthParam(undefined, now)).toEqual({ year: 2026, month: 11 });
  });

  it("formatea y cruza de año", () => {
    expect(monthParam({ year: 2026, month: 0 })).toBe("2026-01");
    expect(shiftMonth({ year: 2026, month: 11 }, 1)).toEqual({ year: 2027, month: 0 });
    expect(shiftMonth({ year: 2026, month: 0 }, -1)).toEqual({ year: 2025, month: 11 });
  });
});

describe("buildMonthGrid", () => {
  it("diciembre 2026 empieza en martes: la cuadrícula arranca el lunes 30 nov", () => {
    const weeks = buildMonthGrid({ year: 2026, month: 11 });
    expect(weeks).toHaveLength(5);
    expect(weeks[0]?.[0]).toEqual({ date: "2026-11-30", day: 30, inMonth: false });
    expect(weeks[0]?.[1]).toEqual({ date: "2026-12-01", day: 1, inMonth: true });
    expect(weeks.at(-1)?.at(-1)).toEqual({ date: "2027-01-03", day: 3, inMonth: false });
    expect(weeks.every((w) => w.length === 7)).toBe(true);
  });

  it("febrero 2027 que empieza en lunes ocupa 4 semanas exactas", () => {
    const weeks = buildMonthGrid({ year: 2027, month: 1 });
    expect(weeks).toHaveLength(4);
    expect(weeks.flat().every((d) => d.inMonth)).toBe(true);
  });

  it("el rango cubre toda la cuadrícula con fin exclusivo", () => {
    const { from, to } = monthGridRange({ year: 2026, month: 11 });
    expect(from.toISOString()).toBe("2026-11-30T00:00:00.000Z");
    expect(to.toISOString()).toBe("2027-01-04T00:00:00.000Z");
  });
});

describe("dueStatus", () => {
  it("pagado gana; si no, vencido solo cuando la fecha ya pasó", () => {
    expect(dueStatus(true, "2026-01-01", "2026-12-30")).toBe("paid");
    expect(dueStatus(false, "2026-12-29", "2026-12-30")).toBe("overdue");
    expect(dueStatus(false, "2026-12-30", "2026-12-30")).toBe("pending");
  });
});

describe("summarizePredial", () => {
  const base = (over: Partial<PredialPropertyInput>): PredialPropertyInput => ({
    propertyId: "p",
    propertyName: "P",
    cadastralKey: "123",
    record: null,
    ...over,
  });

  it("solo cuenta inmuebles que pagan predial y separa pagados de faltantes", () => {
    const s = summarizePredial(
      [
        base({
          propertyId: "a",
          propertyName: "Inbursa",
          record: { isPaid: true, totalAmount: 13969, paidAmount: 13969, dueDate: "2026-03-31", payerLabel: null },
        }),
        base({
          propertyId: "b",
          propertyName: "Olivares",
          record: { isPaid: false, totalAmount: 10517, paidAmount: null, dueDate: "2026-06-30", payerLabel: null },
        }),
        // Lo paga un tercero, pero sigue faltando hasta confirmarlo.
        base({
          propertyId: "c",
          propertyName: "La Jolla",
          record: { isPaid: false, totalAmount: null, paidAmount: null, dueDate: "2027-03-31", payerLabel: "JC" },
        }),
        base({ propertyId: "d", propertyName: "Bodega" }), // clave catastral sin registro
        base({ propertyId: "e", propertyName: "Nayarit", cadastralKey: null }), // no paga predial
      ],
      "2026-12-30",
    );
    expect(s.total).toBe(4);
    expect(s.paid).toBe(1);
    expect(s.paidAmount).toBe(13969);
    expect(s.pendingAmount).toBe(10517);
    expect(s.overdue).toBe(1);
    expect(s.missing.map((m) => [m.propertyName, m.status])).toEqual([
      ["Olivares", "overdue"],
      ["La Jolla", "pending"],
      ["Bodega", "unregistered"],
    ]);
  });

  it("un predial registrado cuenta aunque el inmueble no tenga clave catastral", () => {
    const s = summarizePredial(
      [
        base({
          cadastralKey: null,
          record: { isPaid: true, totalAmount: 500, paidAmount: null, dueDate: "2026-03-31", payerLabel: null },
        }),
      ],
      "2026-12-30",
    );
    expect(s).toMatchObject({ total: 1, paid: 1, paidAmount: 500, missing: [] });
  });
});
