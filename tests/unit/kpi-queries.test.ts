import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  buildPeriod,
  computeAvgResolutionDays,
  computeAvgVacancyDays,
  computeCollectionRate,
  computeMaintenanceCostPerSqm,
  computeMrr,
  computeOccupancyRate,
  computeOverdueRate,
  computeRenewalRate,
  computeRoi,
  computeTenantTurnover,
  dueCutoff,
  hasRenewal,
  isPaidOnTime,
  monthsElapsed,
  snapshotAt,
  type CollectionRent,
  type TenancyContract,
} from "@/server/services/kpi-queries-helpers";

const dec = (n: number | string) => new Prisma.Decimal(n);
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));
const days = (n: number) => n * 24 * 60 * 60 * 1000;

function tenancy(overrides: Partial<TenancyContract> = {}): TenancyContract {
  return {
    id: "c1",
    unitId: "u1",
    lesseeId: "l1",
    status: "ACTIVE",
    startDate: utc(2025, 0, 1),
    endDate: utc(2025, 11, 31),
    ...overrides,
  };
}

function rent(overrides: Partial<CollectionRent> = {}): CollectionRent {
  return {
    amountDue: dec(10000),
    amountPaid: dec(0),
    amountWaived: dec(0),
    dueDate: utc(2026, 2, 5),
    payments: [],
    ...overrides,
  };
}

describe("periodo", () => {
  it("arma el rango del año completo cuando no se pasa mes", () => {
    const p = buildPeriod(2026, undefined, utc(2026, 11, 15));
    expect(p.start.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(p.end.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("arma el rango de un mes específico", () => {
    const p = buildPeriod(2026, 4, utc(2026, 11, 15));
    expect(p.start.toISOString()).toBe("2026-04-01T00:00:00.000Z");
    expect(p.end.toISOString()).toBe("2026-05-01T00:00:00.000Z");
  });

  it("cutoff es 'ahora' cuando el periodo aún no termina y el fin cuando ya pasó", () => {
    const now = utc(2026, 3, 15);
    expect(buildPeriod(2026, 4, now).cutoff.getTime()).toBe(now.getTime());
    const past = buildPeriod(2026, 4, utc(2026, 6, 1));
    expect(past.cutoff.toISOString()).toBe(past.end.toISOString());
  });

  it("monthsElapsed cuenta meses calendario hasta el corte", () => {
    expect(monthsElapsed(buildPeriod(2026, undefined, new Date("2026-12-06T15:00:00Z")))).toBe(12);
    expect(monthsElapsed(buildPeriod(2026, undefined, new Date("2026-03-01T10:00:00Z")))).toBe(3);
    expect(monthsElapsed(buildPeriod(2025, undefined, utc(2026, 5, 1)))).toBe(12);
    expect(monthsElapsed(buildPeriod(2026, 4, utc(2026, 11, 1)))).toBe(1);
  });

  it("dueCutoff trunca a medianoche y snapshotAt no se sale del periodo", () => {
    const p = buildPeriod(2026, undefined, new Date("2026-12-06T15:00:00Z"));
    expect(dueCutoff(p).toISOString()).toBe("2026-12-06T00:00:00.000Z");
    const past = buildPeriod(2025, undefined, utc(2026, 5, 1));
    expect(snapshotAt(past).toISOString()).toBe("2025-12-31T23:59:59.999Z");
  });
});

describe("computeOccupancyRate", () => {
  const AT = utc(2026, 5, 15);

  it("devuelve null sin locales", () => {
    expect(computeOccupancyRate([], [], AT)).toBeNull();
  });

  it("cuenta como ocupado el local con contrato firmado que cubre la fecha", () => {
    const r = computeOccupancyRate(
      ["u1", "u2", "u3"],
      [
        { unitId: "u1", status: "ACTIVE", startDate: utc(2026, 0, 1), endDate: utc(2026, 11, 31) },
        // Vencido, pero cubría la fecha consultada (ocupación histórica).
        { unitId: "u2", status: "EXPIRED", startDate: utc(2025, 0, 1), endDate: utc(2026, 5, 30) },
        // Borrador: no ocupa.
        { unitId: "u3", status: "DRAFT", startDate: utc(2026, 0, 1), endDate: utc(2026, 11, 31) },
      ],
      AT,
    );
    expect(r?.raw).toBeCloseTo(66.666, 1);
    expect(r?.detail).toBe("2 de 3 locales rentados");
  });

  it("un contrato pendiente de renovación ocupa aunque ya pasó su fin", () => {
    const r = computeOccupancyRate(
      ["u1"],
      [{ unitId: "u1", status: "PENDING_RENEWAL", startDate: utc(2025, 0, 1), endDate: utc(2025, 11, 31) }],
      AT,
    );
    expect(r?.raw).toBe(100);
  });

  it("un contrato que arranca después de la fecha no ocupa todavía", () => {
    const r = computeOccupancyRate(
      ["u1"],
      [{ unitId: "u1", status: "ACTIVE", startDate: utc(2026, 6, 1), endDate: utc(2027, 5, 30) }],
      AT,
    );
    expect(r?.raw).toBe(0);
    expect(r?.status).toBe("bad");
  });
});

describe("computeAvgVacancyDays", () => {
  it("promedia días entre contratos de distinto inquilino", () => {
    const r = computeAvgVacancyDays(
      [
        { unitId: "u1", lesseeId: "B", startDate: utc(2026, 1, 1) },
        { unitId: "u2", lesseeId: "D", startDate: utc(2026, 2, 1) },
      ],
      [
        { unitId: "u1", lesseeId: "A", endDate: utc(2026, 0, 2) }, // 30 días
        { unitId: "u2", lesseeId: "C", endDate: utc(2026, 0, 30) }, // 30 días
      ],
    );
    expect(r?.raw).toBe(30);
    expect(r?.status).toBe("good");
  });

  it("una renovación del mismo inquilino no es vacancia", () => {
    const r = computeAvgVacancyDays(
      [{ unitId: "u1", lesseeId: "A", startDate: utc(2026, 1, 1) }],
      [{ unitId: "u1", lesseeId: "A", endDate: utc(2026, 0, 31) }],
    );
    expect(r).toBeNull();
  });

  it("devuelve null sin contratos nuevos o sin contrato previo", () => {
    expect(computeAvgVacancyDays([], [])).toBeNull();
    expect(
      computeAvgVacancyDays([{ unitId: "u1", lesseeId: "A", startDate: utc(2026, 1, 1) }], []),
    ).toBeNull();
  });

  it("descarta huecos absurdos (> 2 años)", () => {
    const r = computeAvgVacancyDays(
      [{ unitId: "u1", lesseeId: "B", startDate: utc(2026, 1, 1) }],
      [{ unitId: "u1", lesseeId: "A", endDate: utc(2020, 0, 1) }],
    );
    expect(r).toBeNull();
  });
});

describe("computeMrr (ingreso cobrado)", () => {
  it("en vista mensual es lo cobrado en el mes, con lo contratado de detalle", () => {
    const period = buildPeriod(2026, 3, utc(2026, 11, 1));
    const r = computeMrr(
      [{ amount: dec(10000) }, { amount: dec(5000) }],
      [{ monthlyAmount: dec(20000) }],
      period,
    );
    expect(r?.raw).toBe(15000);
    expect(r?.detail).toMatch(/^Contratado/);
    expect(r?.status).toBe("neutral");
  });

  it("en vista anual promedia lo cobrado entre los meses transcurridos", () => {
    const period = buildPeriod(2026, undefined, new Date("2026-03-20T12:00:00Z"));
    const r = computeMrr([{ amount: dec(30000) }], [{ monthlyAmount: dec(10000) }], period);
    expect(r?.raw).toBe(10000);
    expect(r?.detail).toMatch(/en 3 meses/);
  });

  it("devuelve null sin cobros ni contratos", () => {
    expect(computeMrr([], [], buildPeriod(2026))).toBeNull();
  });

  it("con contratos pero sin cobros muestra 0", () => {
    const r = computeMrr([], [{ monthlyAmount: dec(8000) }], buildPeriod(2026, 3, utc(2026, 5, 1)));
    expect(r?.raw).toBe(0);
  });
});

describe("computeCollectionRate", () => {
  it("devuelve null sin rentas exigibles", () => {
    expect(computeCollectionRate([])).toBeNull();
    expect(computeCollectionRate([rent({ amountWaived: dec(10000) })])).toBeNull();
  });

  it("pondera por monto, cuenta pagos parciales y topa sobrepagos", () => {
    const r = computeCollectionRate([
      rent({ amountPaid: dec(10000) }),
      rent({ amountPaid: dec(5000) }), // parcial
      rent({ amountPaid: dec(15000) }), // sobrepago: cuenta 10,000
      rent(), // nada
    ]);
    expect(r?.raw).toBeCloseTo(62.5, 5); // 25,000 / 40,000
    expect(r?.status).toBe("bad");
  });

  it("descuenta lo condonado del monto exigible", () => {
    const r = computeCollectionRate([rent({ amountPaid: dec(6000), amountWaived: dec(4000) })]);
    expect(r?.raw).toBe(100);
  });

  it("el detalle reporta la puntualidad", () => {
    const r = computeCollectionRate([
      rent({ amountPaid: dec(10000), payments: [{ amount: dec(10000), paymentDate: utc(2026, 2, 1) }] }),
      rent({ amountPaid: dec(10000), payments: [{ amount: dec(10000), paymentDate: utc(2026, 2, 20) }] }),
    ]);
    expect(r?.raw).toBe(100);
    expect(r?.detail).toBe("1 de 2 rentas pagadas a tiempo");
  });
});

describe("isPaidOnTime", () => {
  it("un pago en la fecha de vencimiento es puntual", () => {
    expect(
      isPaidOnTime(
        rent({ amountPaid: dec(10000), payments: [{ amount: dec(10000), paymentDate: utc(2026, 2, 5) }] }),
      ),
    ).toBe(true);
  });

  it("un mes pagado por adelantado (sin Payment) es puntual", () => {
    expect(isPaidOnTime(rent({ amountPaid: dec(10000) }))).toBe(true);
  });

  it("si una parte se pagó tarde no es puntual", () => {
    expect(
      isPaidOnTime(
        rent({
          amountPaid: dec(10000),
          payments: [
            { amount: dec(6000), paymentDate: utc(2026, 2, 1) },
            { amount: dec(4000), paymentDate: utc(2026, 2, 9) },
          ],
        }),
      ),
    ).toBe(false);
  });
});

describe("computeOverdueRate", () => {
  it("devuelve null si no hubo nada exigible", () => {
    expect(computeOverdueRate([])).toBeNull();
  });

  it("incluye saldos de rentas parciales y descuenta condonaciones", () => {
    const r = computeOverdueRate([
      { amountDue: dec(10000), amountPaid: dec(10000), amountWaived: dec(0) },
      { amountDue: dec(10000), amountPaid: dec(4000), amountWaived: dec(0) }, // 6,000 vencido
      { amountDue: dec(10000), amountPaid: dec(0), amountWaived: dec(10000) }, // condonada
    ]);
    expect(r?.raw).toBeCloseTo(30, 5); // 6,000 / 20,000
    expect(r?.status).toBe("bad");
  });

  it("sin saldo vencido está en verde", () => {
    const r = computeOverdueRate([{ amountDue: dec(10000), amountPaid: dec(10000), amountWaived: dec(0) }]);
    expect(r?.raw).toBe(0);
    expect(r?.status).toBe("good");
  });
});

describe("hasRenewal", () => {
  it("reconoce un contrato del mismo inquilino y local que arranca cerca del fin", () => {
    const old = tenancy({ status: "EXPIRED" });
    const next = tenancy({ id: "c2", startDate: utc(2026, 0, 1), endDate: utc(2026, 11, 31) });
    expect(hasRenewal(old, [old, next])).toBe(true);
  });

  it("no cuenta otro inquilino ni un arranque muy posterior", () => {
    const old = tenancy({ status: "EXPIRED" });
    const other = tenancy({ id: "c2", lesseeId: "l2", startDate: utc(2026, 0, 1) });
    const late = tenancy({ id: "c3", startDate: utc(2026, 5, 1) });
    expect(hasRenewal(old, [old, other, late])).toBe(false);
  });

  it("un borrador solo cuenta si se pide", () => {
    const old = tenancy({ status: "PENDING_RENEWAL" });
    const draft = tenancy({ id: "c2", status: "DRAFT", startDate: utc(2026, 0, 1) });
    expect(hasRenewal(old, [old, draft])).toBe(false);
    expect(hasRenewal(old, [old, draft], { includeDrafts: true })).toBe(true);
  });
});

describe("computeTenantTurnover", () => {
  const period = buildPeriod(2026, undefined, utc(2026, 11, 31));

  it("cuenta salidas reales sobre los inquilinos del periodo", () => {
    const r = computeTenantTurnover(
      [
        // Salió (vencido, nadie siguió).
        tenancy({ id: "a", unitId: "u1", lesseeId: "A", status: "EXPIRED", startDate: utc(2025, 5, 1), endDate: utc(2026, 4, 31) }),
        // Renovó: no es salida.
        tenancy({ id: "b1", unitId: "u2", lesseeId: "B", status: "EXPIRED", startDate: utc(2025, 2, 1), endDate: utc(2026, 1, 28) }),
        tenancy({ id: "b2", unitId: "u2", lesseeId: "B", status: "ACTIVE", startDate: utc(2026, 2, 1), endDate: utc(2027, 1, 28) }),
        // Sigue vigente.
        tenancy({ id: "c", unitId: "u3", lesseeId: "C", status: "ACTIVE", startDate: utc(2026, 0, 1), endDate: utc(2026, 11, 31) }),
        // Terminó antes de tiempo: salida.
        tenancy({ id: "d", unitId: "u4", lesseeId: "D", status: "TERMINATED", startDate: utc(2025, 0, 1), endDate: utc(2026, 7, 15) }),
      ],
      period,
    );
    expect(r?.raw).toBe(50); // 2 salidas de 4 pares local-inquilino
    expect(r?.detail).toBe("2 inquilinos salieron de 4");
  });

  it("devuelve null sin contratos en el periodo", () => {
    expect(computeTenantTurnover([], period)).toBeNull();
  });
});

describe("computeRenewalRate", () => {
  const period = buildPeriod(2026, undefined, utc(2026, 11, 31));

  it("cuenta renovados entre los que llegaron a su fin con decisión tomada", () => {
    const r = computeRenewalRate(
      [
        tenancy({ id: "a1", unitId: "u1", lesseeId: "A", status: "EXPIRED", endDate: utc(2026, 2, 31), startDate: utc(2025, 3, 1) }),
        tenancy({ id: "a2", unitId: "u1", lesseeId: "A", status: "ACTIVE", startDate: utc(2026, 3, 1), endDate: utc(2027, 2, 31) }),
        tenancy({ id: "b", unitId: "u2", lesseeId: "B", status: "EXPIRED", endDate: utc(2026, 5, 30), startDate: utc(2025, 6, 1) }),
        // Pendiente sin decisión: no cuenta todavía.
        tenancy({ id: "c", unitId: "u3", lesseeId: "C", status: "PENDING_RENEWAL", endDate: utc(2026, 8, 30), startDate: utc(2025, 9, 1) }),
        // Terminación anticipada: no es candidato a renovación.
        tenancy({ id: "d", unitId: "u4", lesseeId: "D", status: "TERMINATED", endDate: utc(2026, 4, 1), startDate: utc(2025, 0, 1) }),
      ],
      period,
    );
    expect(r?.raw).toBe(50);
    expect(r?.detail).toBe("1 de 2 contratos renovados");
  });

  it("devuelve null si nada llegó a su fin", () => {
    expect(computeRenewalRate([tenancy({ endDate: utc(2027, 0, 1) })], period)).toBeNull();
  });
});

describe("computeMaintenanceCostPerSqm", () => {
  it("devuelve null sin área o sin mantenimientos", () => {
    expect(computeMaintenanceCostPerSqm([{ cost: dec(100) }], 0)).toBeNull();
    expect(computeMaintenanceCostPerSqm([], 100)).toBeNull();
  });

  it("divide el costo entre el área", () => {
    const r = computeMaintenanceCostPerSqm([{ cost: dec(3000) }, { cost: dec(2000) }], 100);
    expect(r?.raw).toBe(50);
    expect(r?.status).toBe("good");
  });
});

describe("computeRoi (margen operativo)", () => {
  it("devuelve null sin cobros", () => {
    expect(computeRoi(dec(0), dec(500))).toBeNull();
  });

  it("calcula (cobrado − egresos) / cobrado", () => {
    const r = computeRoi(dec(100000), dec(30000));
    expect(r?.raw).toBeCloseTo(70, 5);
    expect(r?.status).toBe("good");
  });

  it("puede ser negativo si los egresos superan lo cobrado", () => {
    const r = computeRoi(dec(10000), dec(25000));
    expect(r?.raw).toBeCloseTo(-150, 5);
    expect(r?.status).toBe("bad");
  });
});

describe("computeAvgResolutionDays", () => {
  it("devuelve null sin mantenimientos completados", () => {
    expect(computeAvgResolutionDays([{ createdAt: utc(2026, 0, 1), completedDate: null }])).toBeNull();
  });

  it("promedia los días de resolución", () => {
    const base = utc(2026, 0, 1);
    const r = computeAvgResolutionDays([
      { createdAt: base, completedDate: new Date(base.getTime() + days(4)) },
      { createdAt: base, completedDate: new Date(base.getTime() + days(10)) },
    ]);
    expect(r?.raw).toBe(7);
    expect(r?.status).toBe("good");
  });
});
