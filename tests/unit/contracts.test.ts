import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireAuth = vi.fn();
const mockRequirePermission = vi.fn();
const mockRevalidatePath = vi.fn();
const mockGenerateRents = vi.fn();
const mockReconcileRents = vi.fn();
const mockSyncUnitStatus = vi.fn();
const mockExpireEnded = vi.fn();
const mockAssertNoOverlap = vi.fn();

const contractMock = {
  create: vi.fn(),
  findFirst: vi.fn(),
  findFirstOrThrow: vi.fn(),
  updateMany: vi.fn(),
  findMany: vi.fn(),
};
const unitMock = {
  findFirst: vi.fn(),
  updateMany: vi.fn(),
};
const lesseeMock = {
  findFirst: vi.fn(),
};
const auditLogMock = { create: vi.fn() };
const userRoleMock = { findFirst: vi.fn() };

const txMock = {
  contract: contractMock,
  unit: unitMock,
};

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
  revalidateTag: vi.fn(),
}));

vi.mock("@/server/auth/get-session", () => ({
  requireAuth: () => mockRequireAuth(),
}));

vi.mock("@/server/auth/permissions", async () => {
  const actual = await vi.importActual<typeof import("@/server/auth/permissions")>(
    "@/server/auth/permissions",
  );
  return {
    ...actual,
    requirePermission: (...args: [string, string]) => mockRequirePermission(...args),
  };
});

vi.mock("@/server/services/rent-generation", () => ({
  generateRentsForContract: (...args: unknown[]) => mockGenerateRents(...args),
  reconcileRentsForContract: (...args: unknown[]) => mockReconcileRents(...args),
}));

vi.mock("@/server/services/contract-lifecycle", () => ({
  syncUnitStatus: (...args: unknown[]) => mockSyncUnitStatus(...args),
  expireEndedContracts: (...args: unknown[]) => mockExpireEnded(...args),
  assertNoOverlappingContract: (...args: unknown[]) => mockAssertNoOverlap(...args),
}));

vi.mock("@/server/prisma/client", () => ({
  prisma: {
    contract: contractMock,
    unit: unitMock,
    lessee: lesseeMock,
    auditLog: auditLogMock,
    userRole: userRoleMock,
    $transaction: async (fn: (tx: typeof txMock) => Promise<unknown>) => fn(txMock),
  },
  prismaUnsafe: {},
}));

const VALID_INPUT = {
  unitId: "unit-1",
  lesseeId: "lessee-1",
  type: "ARRENDAMIENTO" as const,
  startDate: new Date(Date.UTC(2026, 0, 1)),
  endDate: new Date(Date.UTC(2026, 11, 31)),
  monthlyAmount: 13500,
  guaranteeAmount: 13500,
  paymentDay: 1,
  lateFeePercentage: 5,
  autoRenew: false,
  friendlyReminderEnabled: false,
  paidInAdvance: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAuth.mockResolvedValue({
    userId: "clerk_1",
    tenantId: "tenant-1",
    user: {},
    dbUser: { id: "db-1", tenantId: "tenant-1" },
  });
  mockRequirePermission.mockResolvedValue(undefined);
  mockSyncUnitStatus.mockResolvedValue("RENTADA");
  mockExpireEnded.mockResolvedValue({ expired: 0, pendingRenewal: 0 });
  mockAssertNoOverlap.mockResolvedValue(undefined);
});

describe("actionCreateContract", () => {
  it("falla cuando la unit ya está RENTADA", async () => {
    unitMock.findFirst.mockResolvedValue({
      id: "unit-1",
      code: "L1",
      status: "RENTADA",
    });

    const { actionCreateContract } = await import("@/server/services/contracts");

    await expect(actionCreateContract(VALID_INPUT)).rejects.toThrow(
      /ya está rentada/i,
    );
    expect(contractMock.create).not.toHaveBeenCalled();
  });

  it("falla cuando el local tiene un contrato vigente aunque su estado esté desfasado", async () => {
    unitMock.findFirst.mockResolvedValue({
      id: "unit-1",
      code: "L1",
      status: "DISPONIBLE",
      property: { status: "EN_RENTA", name: "Plaza Test" },
    });
    contractMock.findFirst.mockResolvedValueOnce({ id: "contract-vigente" });

    const { actionCreateContract } = await import("@/server/services/contracts");

    await expect(actionCreateContract(VALID_INPUT)).rejects.toThrow(/ya está rentada/i);
    expect(contractMock.create).not.toHaveBeenCalled();
  });

  it("crea contrato en DRAFT, aparta el local (sync) y escribe AuditLog", async () => {
    unitMock.findFirst.mockResolvedValue({
      id: "unit-1",
      code: "L1",
      status: "DISPONIBLE",
      // El código valida que el inmueble no esté BLOQUEADO antes de crear.
      property: { status: "EN_RENTA", name: "Plaza Test" },
    });
    lesseeMock.findFirst.mockResolvedValue({ id: "lessee-1" });
    contractMock.create.mockResolvedValue({
      id: "contract-1",
      unitId: "unit-1",
      lesseeId: "lessee-1",
      monthlyAmount: { toString: () => "13500" },
      startDate: new Date(Date.UTC(2026, 0, 1)),
      endDate: new Date(Date.UTC(2026, 11, 31)),
    });

    const { actionCreateContract } = await import("@/server/services/contracts");
    const result = await actionCreateContract(VALID_INPUT);

    expect(result).toMatchObject({ id: "contract-1" });
    expect(contractMock.create).toHaveBeenCalledOnce();
    const createArg = contractMock.create.mock.calls[0]?.[0] as {
      data: { tenantId: string; status: string };
    };
    expect(createArg.data.tenantId).toBe("tenant-1");
    expect(createArg.data.status).toBe("DRAFT");

    // El estado del local lo deriva syncUnitStatus dentro de la transacción.
    expect(mockSyncUnitStatus).toHaveBeenCalledWith(txMock, "tenant-1", "unit-1");

    expect(auditLogMock.create).toHaveBeenCalledOnce();
    const auditArg = auditLogMock.create.mock.calls[0]?.[0] as {
      data: { entityType: string; action: string };
    };
    expect(auditArg.data.entityType).toBe("Contract");
    expect(auditArg.data.action).toBe("CREATE");
  });
});

describe("actionUpdateContract", () => {
  it("DRAFT→ACTIVE vía edición genera las rentas del contrato", async () => {
    contractMock.findFirst.mockResolvedValue({
      id: "contract-1",
      status: "DRAFT",
      unitId: "unit-1",
      startDate: new Date(Date.UTC(2026, 0, 1)),
      endDate: new Date(Date.UTC(2026, 11, 31)),
    });
    contractMock.updateMany.mockResolvedValue({ count: 1 });
    contractMock.findFirstOrThrow.mockResolvedValue({ status: "ACTIVE" });
    mockGenerateRents.mockResolvedValue({ created: 12, skipped: 0, total: 12 });

    const { actionUpdateContract } = await import("@/server/services/contracts");
    await actionUpdateContract("contract-1", { status: "ACTIVE" });

    expect(mockGenerateRents).toHaveBeenCalledWith("tenant-1", "contract-1");
    expect(mockReconcileRents).not.toHaveBeenCalled();
    expect(mockAssertNoOverlap).toHaveBeenCalledOnce();
    expect(mockExpireEnded).toHaveBeenCalledWith("tenant-1", { unitId: "unit-1" });
    expect(mockSyncUnitStatus).toHaveBeenCalledWith(expect.anything(), "tenant-1", "unit-1", {
      releaseReservation: true,
    });

    const aArg = auditLogMock.create.mock.calls[0]?.[0] as {
      data: { changes: { transition?: { from: string; to: string }; rentsCreated?: number } };
    };
    expect(aArg.data.changes.transition).toEqual({ from: "DRAFT", to: "ACTIVE" });
    expect(aArg.data.changes.rentsCreated).toBe(12);
  });

  it("contrato ya ACTIVE + cambio de términos re-sincroniza (no re-genera)", async () => {
    contractMock.findFirst.mockResolvedValue({ id: "contract-1", status: "ACTIVE" });
    contractMock.updateMany.mockResolvedValue({ count: 1 });
    contractMock.findFirstOrThrow.mockResolvedValue({ status: "ACTIVE" });
    mockReconcileRents.mockResolvedValue({
      created: 1, removed: 0, resynced: 3, keptWithPayments: 0,
    });

    const { actionUpdateContract } = await import("@/server/services/contracts");
    const result = await actionUpdateContract("contract-1", { monthlyAmount: 15000 });

    expect(mockReconcileRents).toHaveBeenCalledWith("tenant-1", "contract-1");
    expect(mockGenerateRents).not.toHaveBeenCalled();
    expect(result.reconcile).toMatchObject({ resynced: 3 });
  });

  it("edición sin activar ni tocar términos no genera ni re-sincroniza", async () => {
    contractMock.findFirst.mockResolvedValue({ id: "contract-1", status: "DRAFT" });
    contractMock.updateMany.mockResolvedValue({ count: 1 });
    contractMock.findFirstOrThrow.mockResolvedValue({ status: "DRAFT" });

    const { actionUpdateContract } = await import("@/server/services/contracts");
    await actionUpdateContract("contract-1", { notes: "nota interna" });

    expect(mockGenerateRents).not.toHaveBeenCalled();
    expect(mockReconcileRents).not.toHaveBeenCalled();
  });
});

describe("actionTerminateContract", () => {
  it("libera la unit (DISPONIBLE) y marca el contrato TERMINATED, sin tocar Rents", async () => {
    contractMock.findFirst.mockResolvedValue({
      id: "contract-1",
      unitId: "unit-1",
      status: "ACTIVE",
      notes: "",
    });
    contractMock.findFirstOrThrow.mockResolvedValue({
      id: "contract-1",
      status: "TERMINATED",
    });

    const { actionTerminateContract } = await import("@/server/services/contracts");

    await actionTerminateContract("contract-1", {
      terminationDate: new Date(Date.UTC(2026, 5, 30)),
      reason: "Inquilino desocupó.",
    });

    expect(contractMock.updateMany).toHaveBeenCalledOnce();
    const cArg = contractMock.updateMany.mock.calls[0]?.[0] as {
      where: { id: string; tenantId: string };
      data: { status: string };
    };
    expect(cArg.where).toEqual({ id: "contract-1", tenantId: "tenant-1" });
    expect(cArg.data.status).toBe("TERMINATED");

    // La liberación del local la hace syncUnitStatus dentro de la transacción.
    expect(mockSyncUnitStatus).toHaveBeenCalledWith(txMock, "tenant-1", "unit-1", {
      releaseReservation: true,
    });

    // Auditoría detallada
    const aArg = auditLogMock.create.mock.calls[0]?.[0] as {
      data: { changes: { reason: string; unitReleased: string } };
    };
    expect(aArg.data.changes.reason).toBe("Inquilino desocupó.");
    expect(aArg.data.changes.unitReleased).toBe("unit-1");
  });
});

describe("actionTerminateContract (fecha)", () => {
  it("no alarga el contrato si la terminación cae después del fin pactado", async () => {
    contractMock.findFirst.mockResolvedValue({
      id: "contract-1",
      unitId: "unit-1",
      status: "PENDING_RENEWAL",
      notes: "",
      endDate: new Date(Date.UTC(2026, 5, 30)),
    });
    contractMock.findFirstOrThrow.mockResolvedValue({ id: "contract-1", status: "TERMINATED" });

    const { actionTerminateContract } = await import("@/server/services/contracts");
    await actionTerminateContract("contract-1", {
      terminationDate: new Date(Date.UTC(2026, 8, 15)),
      reason: "No renovó.",
    });

    const cArg = contractMock.updateMany.mock.calls[0]?.[0] as { data: { endDate: Date } };
    expect(cArg.data.endDate.toISOString()).toBe("2026-06-30T00:00:00.000Z");
  });
});

describe("actionRenewContract", () => {
  const PARENT = {
    id: "contract-1",
    unitId: "unit-1",
    lesseeId: "lessee-1",
    type: "ARRENDAMIENTO",
    guaranteeAmount: "13500",
    paymentDay: 1,
    lateFeePercentage: null,
    autoRenew: false,
    friendlyReminderEnabled: false,
    paymentMethodNote: null,
    bankAccount: null,
  };
  const RENEW_INPUT = {
    newStartDate: new Date(Date.UTC(2027, 0, 1)),
    newEndDate: new Date(Date.UTC(2027, 11, 31)),
    newAmount: 14000,
  };

  it("renueva un contrato vencido sin resucitarlo y aparta el local", async () => {
    contractMock.findFirst
      .mockResolvedValueOnce({ ...PARENT, status: "EXPIRED" }) // parent
      .mockResolvedValueOnce(null); // nadie más tiene el local
    contractMock.create.mockResolvedValue({ id: "contract-2" });

    const { actionRenewContract } = await import("@/server/services/contracts");
    await actionRenewContract("contract-1", RENEW_INPUT);

    expect(contractMock.create).toHaveBeenCalledOnce();
    expect(contractMock.updateMany).not.toHaveBeenCalled();
    expect(mockSyncUnitStatus).toHaveBeenCalledWith(expect.anything(), "tenant-1", "unit-1");
  });

  it("rechaza renovar un vencido si el local ya es de otro inquilino", async () => {
    contractMock.findFirst
      .mockResolvedValueOnce({ ...PARENT, status: "EXPIRED" })
      .mockResolvedValueOnce({ lessee: { legalName: "Otro SA" } });

    const { actionRenewContract } = await import("@/server/services/contracts");
    await expect(actionRenewContract("contract-1", RENEW_INPUT)).rejects.toThrow(/Otro SA/);
    expect(contractMock.create).not.toHaveBeenCalled();
  });

  it("un contrato vigente queda pendiente de renovación", async () => {
    contractMock.findFirst.mockResolvedValueOnce({ ...PARENT, status: "ACTIVE" });
    contractMock.create.mockResolvedValue({ id: "contract-2" });

    const { actionRenewContract } = await import("@/server/services/contracts");
    await actionRenewContract("contract-1", RENEW_INPUT);

    const arg = contractMock.updateMany.mock.calls[0]?.[0] as { data: { status: string } };
    expect(arg.data.status).toBe("PENDING_RENEWAL");
  });

  it("rechaza renovar un contrato terminado", async () => {
    contractMock.findFirst.mockResolvedValueOnce({ ...PARENT, status: "TERMINATED" });
    const { actionRenewContract } = await import("@/server/services/contracts");
    await expect(actionRenewContract("contract-1", RENEW_INPUT)).rejects.toThrow(/renovar/);
  });
});

describe("actionActivateContract", () => {
  it("activa el contrato y dispara la generación de rentas", async () => {
    contractMock.findFirst.mockResolvedValue({
      id: "contract-1",
      status: "DRAFT",
    });
    contractMock.findFirstOrThrow.mockResolvedValue({
      id: "contract-1",
      status: "ACTIVE",
    });
    mockGenerateRents.mockResolvedValue({ contractId: "contract-1", created: 12, skipped: 0, total: 12 });

    const { actionActivateContract } = await import("@/server/services/contracts");
    const result = await actionActivateContract("contract-1");

    expect(result.rentsCreated).toBe(12);
    expect(mockGenerateRents).toHaveBeenCalledWith("tenant-1", "contract-1");
    expect(mockSyncUnitStatus).toHaveBeenCalled();
    const arg = contractMock.updateMany.mock.calls[0]?.[0] as {
      data: { status: string };
    };
    expect(arg.data.status).toBe("ACTIVE");
  });

  it("no activa si se empalma con otro contrato vigente del local", async () => {
    contractMock.findFirst.mockResolvedValue({ id: "contract-1", status: "DRAFT", unitId: "unit-1" });
    mockAssertNoOverlap.mockRejectedValueOnce(new Error("El local ya tiene un contrato vigente"));
    const { actionActivateContract } = await import("@/server/services/contracts");
    await expect(actionActivateContract("contract-1")).rejects.toThrow(/vigente/);
    expect(contractMock.updateMany).not.toHaveBeenCalled();
  });

  it("rechaza activar un contrato que no está en DRAFT", async () => {
    contractMock.findFirst.mockResolvedValue({ id: "contract-1", status: "ACTIVE" });
    const { actionActivateContract } = await import("@/server/services/contracts");
    await expect(actionActivateContract("contract-1")).rejects.toThrow(/borrador/i);
    expect(mockGenerateRents).not.toHaveBeenCalled();
  });
});
