import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@/generated/prisma/client";

const mockRequireAuth = vi.fn();
const mockRequirePermission = vi.fn();
const mockRevalidatePath = vi.fn();

const maintenanceMock = {
  create: vi.fn(),
  findFirst: vi.fn(),
  findFirstOrThrow: vi.fn(),
  update: vi.fn(),
};
const propertyMock = { findFirst: vi.fn(), findFirstOrThrow: vi.fn() };
const expenseMock = {
  create: vi.fn(),
  findFirst: vi.fn(),
  updateMany: vi.fn(),
  deleteMany: vi.fn(),
};
const expenseCategoryMock = { findFirst: vi.fn() };
const unitMock = { findFirst: vi.fn() };
const auditLogMock = { create: vi.fn() };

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
vi.mock("@/server/prisma/client", () => ({
  prisma: {
    maintenance: maintenanceMock,
    property: propertyMock,
    expense: expenseMock,
    expenseCategory: expenseCategoryMock,
    unit: unitMock,
    auditLog: auditLogMock,
  },
  prismaUnsafe: {},
}));

const TENANT = "tenant-1";
const USER = "user-1";
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAuth.mockResolvedValue({
    userId: "clerk_1",
    tenantId: TENANT,
    user: {},
    dbUser: { id: USER, tenantId: TENANT },
  });
  mockRequirePermission.mockResolvedValue(undefined);
  propertyMock.findFirstOrThrow.mockResolvedValue({
    id: "prop-1",
    name: "Plaza Progreso",
    managerEntityId: "entity-1",
  });
  maintenanceMock.create.mockResolvedValue({ id: "maint-1" });
  // syncMaintenanceExpense relee el mantenimiento; por defecto no hay egreso ligado.
  maintenanceMock.findFirst.mockResolvedValue(null);
  expenseMock.findFirst.mockResolvedValue(null);
  expenseMock.create.mockResolvedValue({ id: "expense-auto-1" });
  propertyMock.findFirst.mockResolvedValue({ name: "Plaza Progreso", managerEntityId: "entity-1" });
  unitMock.findFirst.mockResolvedValue(null);
});

/** Lo que syncMaintenanceExpense lee del mantenimiento recién guardado. */
function storedMaintenance(overrides: Record<string, unknown> = {}) {
  return {
    id: "maint-1",
    title: "Cambio de vidrio",
    cost: new Prisma.Decimal(3500),
    vendor: null,
    status: "PLANNED",
    responsibility: "OWNER",
    scheduledDate: utc(2026, 4, 20),
    createdAt: utc(2026, 4, 1),
    propertyId: "prop-1",
    unitId: null,
    ...overrides,
  };
}

// ============================================================================
// actionCreateMaintenance
// ============================================================================

describe("actionCreateMaintenance", () => {
  it("crea mantenimiento sin costo — no crea egreso", async () => {
    const { actionCreateMaintenance } = await import("@/server/services/maintenances");
    const result = await actionCreateMaintenance({
      propertyId: "prop-1",
      title: "Revisión eléctrica",
      type: "PREVENTIVE",
      responsibility: "OWNER",
      isRecurring: false,
      scheduledDate: undefined,
      cost: undefined,
    });

    expect(result).toMatchObject({ id: "maint-1" });
    expect(expenseMock.create).not.toHaveBeenCalled();

    const createArg = maintenanceMock.create.mock.calls[0]?.[0] as {
      data: { status: string; tenantId: string };
    };
    expect(createArg.data.status).toBe("PLANNED");
    expect(createArg.data.tenantId).toBe(TENANT);
  });

  it("crea mantenimiento con costo → auto-crea egreso ligado", async () => {
    expenseCategoryMock.findFirst.mockResolvedValue({ id: "cat-mant" });
    maintenanceMock.findFirst.mockResolvedValue(storedMaintenance());

    const { actionCreateMaintenance } = await import("@/server/services/maintenances");
    await actionCreateMaintenance({
      propertyId: "prop-1",
      title: "Cambio de vidrio",
      type: "CORRECTIVE",
      responsibility: "OWNER",
      isRecurring: false,
      cost: 3500,
      scheduledDate: utc(2026, 4, 20),
    });

    expect(expenseMock.create).toHaveBeenCalledOnce();
    const expenseArg = expenseMock.create.mock.calls[0]?.[0] as {
      data: {
        tenantId: string;
        legalEntityId: string;
        amount: Prisma.Decimal;
        isPaid: boolean;
        notes: string;
        propertyId: string;
      };
    };
    expect(expenseArg.data.tenantId).toBe(TENANT);
    expect(expenseArg.data.legalEntityId).toBe("entity-1");
    expect(expenseArg.data.amount.toString()).toBe("3500");
    expect(expenseArg.data.isPaid).toBe(false);
    expect(expenseArg.data.notes).toContain("[maintenance:maint-1]");
    expect(expenseArg.data.propertyId).toBe("prop-1");
  });

  it("con costo pero sin categoría MANTENIMIENTO_PLAZAS — no crea egreso", async () => {
    expenseCategoryMock.findFirst.mockResolvedValue(null);
    maintenanceMock.findFirst.mockResolvedValue(storedMaintenance({ title: "Pintura" }));

    const { actionCreateMaintenance } = await import("@/server/services/maintenances");
    await actionCreateMaintenance({
      propertyId: "prop-1",
      title: "Pintura",
      type: "PREVENTIVE",
      responsibility: "OWNER",
      isRecurring: false,
      cost: 2000,
      scheduledDate: undefined,
    });

    expect(expenseMock.create).not.toHaveBeenCalled();
  });

  it("incluye código de unidad en la descripción del egreso", async () => {
    expenseCategoryMock.findFirst.mockResolvedValue({ id: "cat-mant" });
    maintenanceMock.findFirst.mockResolvedValue(
      storedMaintenance({ title: "Plomería", unitId: "unit-7" }),
    );
    unitMock.findFirst.mockResolvedValue({ id: "unit-7", code: "L7" });

    const { actionCreateMaintenance } = await import("@/server/services/maintenances");
    await actionCreateMaintenance({
      propertyId: "prop-1",
      unitId: "unit-7",
      title: "Plomería",
      type: "CORRECTIVE",
      responsibility: "OWNER",
      isRecurring: false,
      cost: 1200,
      scheduledDate: undefined,
    });

    const expenseArg = expenseMock.create.mock.calls[0]?.[0] as {
      data: { description: string };
    };
    expect(expenseArg.data.description).toContain("L7");
  });

  it("rechaza un local que no es del inmueble ni del tenant", async () => {
    propertyMock.findFirstOrThrow.mockResolvedValue({ id: "prop-1" });
    unitMock.findFirst.mockResolvedValue(null);

    const { actionCreateMaintenance } = await import("@/server/services/maintenances");
    await expect(
      actionCreateMaintenance({
        propertyId: "prop-1",
        unitId: "unit-ajena",
        title: "Plomería",
        type: "CORRECTIVE",
        responsibility: "OWNER",
        isRecurring: false,
        cost: 1200,
        scheduledDate: undefined,
      }),
    ).rejects.toThrow(/no pertenece/i);
    expect(maintenanceMock.create).not.toHaveBeenCalled();
    const unitWhere = unitMock.findFirst.mock.calls[0]?.[0] as {
      where: { id: string; tenantId: string; propertyId: string };
    };
    expect(unitWhere.where).toEqual({ id: "unit-ajena", tenantId: TENANT, propertyId: "prop-1" });
  });

  it("a cargo del inquilino no genera egreso del dueño", async () => {
    expenseCategoryMock.findFirst.mockResolvedValue({ id: "cat-mant" });
    maintenanceMock.findFirst.mockResolvedValue(storedMaintenance({ responsibility: "LESSEE" }));

    const { actionCreateMaintenance } = await import("@/server/services/maintenances");
    await actionCreateMaintenance({
      propertyId: "prop-1",
      title: "Plomería",
      type: "CORRECTIVE",
      responsibility: "LESSEE",
      isRecurring: false,
      cost: 1200,
      scheduledDate: undefined,
    });

    expect(expenseMock.create).not.toHaveBeenCalled();
  });

  it("falla si la propiedad no pertenece al tenant", async () => {
    propertyMock.findFirstOrThrow.mockRejectedValue(new Error("Not found"));

    const { actionCreateMaintenance } = await import("@/server/services/maintenances");
    await expect(
      actionCreateMaintenance({
        propertyId: "prop-x",
        title: "Test",
        type: "PREVENTIVE",
        responsibility: "OWNER",
        isRecurring: false,
        scheduledDate: undefined,
        cost: undefined,
      }),
    ).rejects.toThrow();
    expect(maintenanceMock.create).not.toHaveBeenCalled();
  });
});

// ============================================================================
// actionUpdateMaintenanceStatus
// ============================================================================

describe("actionUpdateMaintenanceStatus", () => {
  it("PLANNED → IN_PROGRESS actualiza status sin completedDate", async () => {
    maintenanceMock.findFirstOrThrow.mockResolvedValue({
      id: "maint-1",
      status: "PLANNED",
    });
    maintenanceMock.update.mockResolvedValue({ id: "maint-1", status: "IN_PROGRESS" });

    const { actionUpdateMaintenanceStatus } = await import("@/server/services/maintenances");
    await actionUpdateMaintenanceStatus({
      maintenanceId: "maint-1",
      status: "IN_PROGRESS",
      completedDate: undefined,
      cost: undefined,
    });

    const updateArg = maintenanceMock.update.mock.calls[0]?.[0] as {
      data: { status: string; completedDate?: Date };
    };
    expect(updateArg.data.status).toBe("IN_PROGRESS");
    expect(updateArg.data.completedDate).toBeUndefined();
  });

  it("→ COMPLETED agrega completedDate automáticamente", async () => {
    maintenanceMock.findFirstOrThrow.mockResolvedValue({
      id: "maint-1",
      status: "IN_PROGRESS",
    });
    maintenanceMock.update.mockResolvedValue({ id: "maint-1", status: "COMPLETED" });

    const { actionUpdateMaintenanceStatus } = await import("@/server/services/maintenances");
    await actionUpdateMaintenanceStatus({
      maintenanceId: "maint-1",
      status: "COMPLETED",
      completedDate: undefined,
      cost: undefined,
    });

    const updateArg = maintenanceMock.update.mock.calls[0]?.[0] as {
      data: { status: string; completedDate: Date };
    };
    expect(updateArg.data.status).toBe("COMPLETED");
    expect(updateArg.data.completedDate).toBeInstanceOf(Date);
  });

  it("acepta completedDate explícita al completar", async () => {
    maintenanceMock.findFirstOrThrow.mockResolvedValue({
      id: "maint-1",
      status: "IN_PROGRESS",
    });
    maintenanceMock.update.mockResolvedValue({ id: "maint-1" });
    const explicitDate = utc(2026, 5, 30);

    const { actionUpdateMaintenanceStatus } = await import("@/server/services/maintenances");
    await actionUpdateMaintenanceStatus({
      maintenanceId: "maint-1",
      status: "COMPLETED",
      completedDate: explicitDate,
      cost: undefined,
    });

    const updateArg = maintenanceMock.update.mock.calls[0]?.[0] as {
      data: { completedDate: Date };
    };
    expect(updateArg.data.completedDate).toEqual(explicitDate);
  });
});

// ============================================================================
// Egreso ligado al editar (syncMaintenanceExpense)
// ============================================================================

describe("egreso ligado al editar un mantenimiento", () => {
  it("si el costo se captura al completar, se crea el egreso", async () => {
    maintenanceMock.findFirstOrThrow.mockResolvedValue({ id: "maint-1", status: "IN_PROGRESS" });
    maintenanceMock.update.mockResolvedValue({ id: "maint-1" });
    maintenanceMock.findFirst.mockResolvedValue(storedMaintenance({ status: "COMPLETED" }));
    expenseCategoryMock.findFirst.mockResolvedValue({ id: "cat-mant" });

    const { actionUpdateMaintenanceStatus } = await import("@/server/services/maintenances");
    await actionUpdateMaintenanceStatus({
      maintenanceId: "maint-1",
      status: "COMPLETED",
      completedDate: undefined,
      cost: 3500,
    });

    expect(expenseMock.create).toHaveBeenCalledOnce();
  });

  it("si ya existe el egreso ligado, lo actualiza en vez de duplicarlo", async () => {
    maintenanceMock.findFirstOrThrow.mockResolvedValue({ id: "maint-1", status: "IN_PROGRESS" });
    maintenanceMock.update.mockResolvedValue({ id: "maint-1" });
    maintenanceMock.findFirst.mockResolvedValue(storedMaintenance({ cost: new Prisma.Decimal(4200) }));
    expenseMock.findFirst.mockResolvedValue({ id: "exp-1", isPaid: false });

    const { actionUpdateMaintenanceStatus } = await import("@/server/services/maintenances");
    await actionUpdateMaintenanceStatus({
      maintenanceId: "maint-1",
      status: "COMPLETED",
      completedDate: undefined,
      cost: 4200,
    });

    expect(expenseMock.create).not.toHaveBeenCalled();
    const arg = expenseMock.updateMany.mock.calls[0]?.[0] as {
      where: { id: string; tenantId: string };
      data: { amount: Prisma.Decimal };
    };
    expect(arg.where).toEqual({ id: "exp-1", tenantId: TENANT });
    expect(arg.data.amount.toString()).toBe("4200");
  });

  it("al cancelar, retira el egreso pendiente pero conserva uno ya pagado", async () => {
    maintenanceMock.findFirstOrThrow.mockResolvedValue({ id: "maint-1", status: "PLANNED" });
    maintenanceMock.update.mockResolvedValue({ id: "maint-1" });
    maintenanceMock.findFirst.mockResolvedValue(storedMaintenance({ status: "CANCELLED" }));
    expenseMock.findFirst.mockResolvedValueOnce({ id: "exp-1", isPaid: false });

    const { actionUpdateMaintenanceStatus } = await import("@/server/services/maintenances");
    const input = {
      maintenanceId: "maint-1",
      status: "CANCELLED" as const,
      completedDate: undefined,
      cost: undefined,
    };
    await actionUpdateMaintenanceStatus(input);
    expect(expenseMock.deleteMany).toHaveBeenCalledWith({ where: { id: "exp-1", tenantId: TENANT } });

    expenseMock.deleteMany.mockClear();
    expenseMock.findFirst.mockResolvedValueOnce({ id: "exp-1", isPaid: true });
    await actionUpdateMaintenanceStatus(input);
    expect(expenseMock.deleteMany).not.toHaveBeenCalled();
  });
});
