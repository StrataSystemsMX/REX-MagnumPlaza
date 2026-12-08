import { describe, expect, it, vi } from "vitest";

// El módulo importa el cliente de Prisma (para las funciones de sincronización);
// aquí solo se prueban las reglas puras.
vi.mock("@/server/prisma/client", () => ({ prisma: {}, prismaUnsafe: {} }));

import {
  daysSinceEnd,
  decideExpiry,
  derivePropertyStatus,
  deriveUnitStatus,
  rangesOverlap,
  startOfUtcDay,
  type LifecycleContract,
} from "@/server/services/contract-lifecycle";

const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));
const TODAY = utc(2026, 11, 6);

function contract(overrides: Partial<LifecycleContract> = {}): LifecycleContract {
  return {
    id: "c1",
    unitId: "u1",
    lesseeId: "l1",
    status: "ACTIVE",
    startDate: utc(2025, 11, 1),
    endDate: utc(2026, 10, 30),
    autoRenew: false,
    ...overrides,
  };
}

describe("decideExpiry", () => {
  it("no toca un contrato que aún no vence", () => {
    const c = contract({ endDate: utc(2026, 11, 31) });
    expect(decideExpiry(c, [c], TODAY)).toBeNull();
  });

  it("el día de su fecha fin el contrato sigue vigente", () => {
    const c = contract({ endDate: TODAY });
    expect(decideExpiry(c, [c], TODAY)).toBeNull();
  });

  it("vence un contrato sin renovación cuya fecha fin ya pasó", () => {
    const c = contract();
    expect(decideExpiry(c, [c], TODAY)).toBe("EXPIRED");
  });

  it("con renovación automática queda pendiente de renovación", () => {
    const c = contract({ autoRenew: true });
    expect(decideExpiry(c, [c], TODAY)).toBe("PENDING_RENEWAL");
  });

  it("con un borrador de renovación del mismo inquilino queda pendiente", () => {
    const c = contract();
    const draft = contract({ id: "c2", status: "DRAFT", startDate: utc(2026, 11, 1) });
    expect(decideExpiry(c, [c, draft], TODAY)).toBe("PENDING_RENEWAL");
  });

  it("un borrador de OTRO inquilino no detiene el vencimiento", () => {
    const c = contract();
    const draft = contract({ id: "c2", lesseeId: "l2", status: "DRAFT", startDate: utc(2026, 11, 1) });
    expect(decideExpiry(c, [c, draft], TODAY)).toBe("EXPIRED");
  });

  it("si ya se activó el sucesor, el pendiente de renovación vence", () => {
    const c = contract({ status: "PENDING_RENEWAL" });
    const child = contract({ id: "c2", status: "ACTIVE", startDate: utc(2026, 11, 1), endDate: utc(2027, 10, 30) });
    expect(decideExpiry(c, [c, child], TODAY)).toBe("EXPIRED");
  });

  it("un pendiente de renovación sin sucesor activo se queda esperando", () => {
    const c = contract({ status: "PENDING_RENEWAL", autoRenew: true });
    expect(decideExpiry(c, [c], TODAY)).toBeNull();
  });

  it("ignora contratos que no están vigentes", () => {
    for (const status of ["DRAFT", "EXPIRED", "TERMINATED", "CANCELLED"] as const) {
      const c = contract({ status });
      expect(decideExpiry(c, [c], TODAY)).toBeNull();
    }
  });

  it("solo considera contratos del mismo local", () => {
    const c = contract({ status: "PENDING_RENEWAL" });
    const otherUnit = contract({ id: "c2", unitId: "u2", status: "ACTIVE", startDate: utc(2026, 11, 1) });
    expect(decideExpiry(c, [c, otherUnit], TODAY)).toBeNull();
  });
});

describe("deriveUnitStatus", () => {
  it("con contrato vigente o en renovación el local está rentado", () => {
    expect(deriveUnitStatus("DISPONIBLE", [{ status: "ACTIVE" }])).toBe("RENTADA");
    expect(deriveUnitStatus("APARTADA", [{ status: "PENDING_RENEWAL" }])).toBe("RENTADA");
    expect(deriveUnitStatus("EN_REMODELACION", [{ status: "ACTIVE" }])).toBe("RENTADA");
  });

  it("un borrador aparta el local libre o desfasado como rentado", () => {
    expect(deriveUnitStatus("DISPONIBLE", [{ status: "DRAFT" }])).toBe("APARTADA");
    expect(deriveUnitStatus("RENTADA", [{ status: "DRAFT" }])).toBe("APARTADA");
  });

  it("un borrador respeta estados manuales", () => {
    expect(deriveUnitStatus("EN_REMODELACION", [{ status: "DRAFT" }])).toBe("EN_REMODELACION");
  });

  it("sin contratos, un local rentado queda libre", () => {
    expect(deriveUnitStatus("RENTADA", [])).toBe("DISPONIBLE");
  });

  it("un apartado manual solo se libera si se pide", () => {
    expect(deriveUnitStatus("APARTADA", [])).toBe("APARTADA");
    expect(deriveUnitStatus("APARTADA", [], { releaseReservation: true })).toBe("DISPONIBLE");
  });

  it("respeta estados manuales sin contratos", () => {
    expect(deriveUnitStatus("NO_DISPONIBLE", [])).toBe("NO_DISPONIBLE");
    expect(deriveUnitStatus("EN_REMODELACION", [], { releaseReservation: true })).toBe(
      "EN_REMODELACION",
    );
  });
});

describe("derivePropertyStatus", () => {
  it("EN_RENTA si algún local está rentado", () => {
    expect(derivePropertyStatus("DISPONIBLE", ["DISPONIBLE", "RENTADA"])).toBe("EN_RENTA");
  });

  it("DISPONIBLE si ningún local está rentado", () => {
    expect(derivePropertyStatus("EN_RENTA", ["DISPONIBLE", "APARTADA"])).toBe("DISPONIBLE");
    expect(derivePropertyStatus("EN_RENTA", [])).toBe("DISPONIBLE");
  });

  it("BLOQUEADO es manual y se respeta", () => {
    expect(derivePropertyStatus("BLOQUEADO", ["RENTADA"])).toBe("BLOQUEADO");
  });
});

describe("helpers de fechas", () => {
  it("rangesOverlap detecta empalmes inclusivos", () => {
    const a = { startDate: utc(2026, 0, 1), endDate: utc(2026, 11, 31) };
    expect(rangesOverlap(a, { startDate: utc(2026, 11, 31), endDate: utc(2027, 11, 31) })).toBe(true);
    expect(rangesOverlap(a, { startDate: utc(2027, 0, 1), endDate: utc(2027, 11, 31) })).toBe(false);
  });

  it("startOfUtcDay trunca a medianoche UTC", () => {
    expect(startOfUtcDay(new Date("2026-12-06T23:59:00Z")).toISOString()).toBe(
      "2026-12-06T00:00:00.000Z",
    );
  });

  it("daysSinceEnd cuenta días vencidos y nunca es negativo", () => {
    expect(daysSinceEnd(utc(2026, 10, 30), TODAY)).toBe(6);
    expect(daysSinceEnd(utc(2026, 11, 31), TODAY)).toBe(0);
  });
});
