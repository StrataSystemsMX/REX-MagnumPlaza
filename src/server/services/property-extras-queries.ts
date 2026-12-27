import { requireAuth } from "@/server/auth/get-session";
import { prisma } from "@/server/prisma/client";
import { MONTH_KEYS } from "@/server/services/budgets-types";
import {
  getContractsWithoutGuarantee,
  getGuarantees,
  type ContractForGuarantee,
  type GuaranteeRow,
} from "@/server/services/guarantees-queries";
import {
  getInvestmentProjects,
  type InvestmentProjectListItem,
} from "@/server/services/inversiones-queries";
import type { NotificationLogRow } from "@/server/services/notifications-queries";
import { unitLabel } from "@/shared/i18n/unit-label";
import type { CommunicationChannel, LeadSource } from "@/generated/prisma/enums";

// =============================================================================
// Secciones de la ficha del inmueble que vienen de otros módulos: fianzas,
// obras, presupuesto, comercialización, avisos, directorio y documentos
// generales. El historial de cambios se carga aparte, al abrir su pestaña
// (property-history-actions.ts), para no frenar la carga inicial.
// =============================================================================

export interface PropertyGuarantees {
  rows: GuaranteeRow[];
  /** Contratos vigentes del inmueble sin depósito registrado (alta). */
  contractsWithout: ContractForGuarantee[];
  totals: { held: number; heldCount: number; returned: number; returnedCount: number };
}

export interface PropertyBudgetLine {
  id: string;
  conceptLabel: string;
  entityCode: string;
  months: number[];
  total: number;
}

export interface PropertyBudget {
  lines: PropertyBudgetLine[];
  /** Presupuesto de ingresos por mes (0-11), suma de las líneas. */
  monthly: number[];
  total: number;
}

export interface PropertyPromoterLink {
  id: string;
  unitId: string;
  unitLabel: string;
  promoterName: string;
  publicToken: string;
  expiresAt: Date;
  visitCount: number;
  leadCount: number;
}

export interface PropertyLead {
  id: string;
  createdAt: Date;
  name: string | null;
  email: string | null;
  phone: string | null;
  message: string | null;
  source: LeadSource;
  contacted: boolean;
  unitLabel: string;
  promoterName: string;
}

export interface PropertyMarketing {
  activeLinks: PropertyPromoterLink[];
  leads: PropertyLead[];
  promoters: { id: string; fullName: string }[];
  totals: { visits: number; leads: number; pendingLeads: number };
}

export interface PropertyDirectoryRow {
  lesseeId: string;
  legalName: string;
  contactName: string | null;
  rfc: string | null;
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  preferredChannel: CommunicationChannel;
  /** Tiene contrato vigente (o por renovar) en el inmueble. */
  isCurrent: boolean;
  units: string[];
  /** Fin del contrato más reciente en el inmueble. */
  lastEndDate: Date;
}

export interface PropertyGeneralDocument {
  id: string;
  filename: string;
  url: string;
  notes: string | null;
  mimeType: string | null;
  createdAt: Date;
}

export interface PropertyExtras {
  guarantees: PropertyGuarantees;
  investments: InvestmentProjectListItem[];
  budget: PropertyBudget;
  marketing: PropertyMarketing;
  notifications: NotificationLogRow[];
  /** lesseeId → razón social, para la columna "Inquilino" de los avisos. */
  lesseeNames: Record<string, string>;
  directory: PropertyDirectoryRow[];
  generalDocuments: PropertyGeneralDocument[];
}

const NOTIFICATIONS_LIMIT = 50;
const LEADS_LIMIT = 100;

export async function getPropertyExtras(propertyId: string, year: number): Promise<PropertyExtras> {
  const { tenantId } = await requireAuth();
  const now = new Date();

  const [
    units,
    contracts,
    guaranteeRows,
    contractsWithout,
    investments,
    budgetLines,
    promoters,
    generalDocuments,
  ] = await Promise.all([
    prisma.unit.findMany({
      where: { tenantId, propertyId },
      select: {
        id: true,
        code: true,
        name: true,
        property: { select: { name: true, type: true } },
      },
    }),
    prisma.contract.findMany({
      where: { tenantId, unit: { propertyId }, status: { notIn: ["DRAFT", "CANCELLED"] } },
      orderBy: { endDate: "desc" },
      select: {
        status: true,
        endDate: true,
        unitId: true,
        lessee: {
          select: {
            id: true,
            legalName: true,
            contactName: true,
            rfc: true,
            email: true,
            phone: true,
            whatsapp: true,
            preferredChannel: true,
          },
        },
      },
    }),
    getGuarantees({ propertyId }),
    getContractsWithoutGuarantee(propertyId),
    getInvestmentProjects({ propertyId }),
    prisma.budgetLine.findMany({
      // BudgetLine has no tenantId column: scope through its Budget.
      where: { propertyId, budget: { tenantId, year } },
      orderBy: { conceptLabel: "asc" },
      select: {
        id: true,
        conceptLabel: true,
        jan: true,
        feb: true,
        mar: true,
        apr: true,
        may: true,
        jun: true,
        jul: true,
        aug: true,
        sep: true,
        oct: true,
        nov: true,
        dec: true,
        budget: { select: { legalEntity: { select: { code: true } } } },
      },
    }),
    prisma.promoter.findMany({
      where: { tenantId, isActive: true },
      orderBy: { fullName: "asc" },
      select: { id: true, fullName: true },
    }),
    prisma.document.findMany({
      where: { tenantId, propertyId, type: "OTHER" },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { id: true, filename: true, url: true, notes: true, mimeType: true, createdAt: true },
    }),
  ]);

  const unitIds = units.map((u) => u.id);
  const labelByUnit = new Map(units.map((u) => [u.id, unitLabel(u, { withName: true })]));
  const lesseeIds = Array.from(new Set(contracts.map((c) => c.lessee.id)));

  const [links, leads, notifications] = await Promise.all([
    unitIds.length
      ? prisma.promoterLink.findMany({
          where: { tenantId, unitId: { in: unitIds }, isActive: true, expiresAt: { gt: now } },
          orderBy: { expiresAt: "asc" },
          select: {
            id: true,
            unitId: true,
            publicToken: true,
            expiresAt: true,
            visitCount: true,
            promoter: { select: { fullName: true } },
            _count: { select: { leads: true } },
          },
        })
      : Promise.resolve([]),
    unitIds.length
      ? prisma.lead.findMany({
          where: { tenantId, promoterLink: { unitId: { in: unitIds } } },
          orderBy: { createdAt: "desc" },
          take: LEADS_LIMIT,
          select: {
            id: true,
            createdAt: true,
            name: true,
            email: true,
            phone: true,
            message: true,
            source: true,
            contacted: true,
            promoterLink: { select: { unitId: true, promoter: { select: { fullName: true } } } },
          },
        })
      : Promise.resolve([]),
    lesseeIds.length
      ? prisma.notificationLog.findMany({
          where: { tenantId, recipientType: "LESSEE", recipientId: { in: lesseeIds } },
          orderBy: { createdAt: "desc" },
          take: NOTIFICATIONS_LIMIT,
        })
      : Promise.resolve([]),
  ]);

  // ---- Fianzas ----------------------------------------------------------------
  const totals = { held: 0, heldCount: 0, returned: 0, returnedCount: 0 };
  for (const g of guaranteeRows) {
    if (g.status === "HELD" || g.status === "PARTIALLY_RETURNED") {
      totals.held += g.amount;
      totals.heldCount += 1;
    } else if (g.status === "RETURNED") {
      totals.returned += g.returnedAmount ?? g.amount;
      totals.returnedCount += 1;
    }
  }

  // ---- Presupuesto (solo ingresos: las líneas de egreso no se ligan a inmueble)
  const monthly = Array.from({ length: 12 }, () => 0);
  const lines: PropertyBudgetLine[] = budgetLines.map((l) => {
    const months = MONTH_KEYS.map((k) => l[k].toNumber());
    months.forEach((v, i) => {
      monthly[i] = (monthly[i] ?? 0) + v;
    });
    return {
      id: l.id,
      conceptLabel: l.conceptLabel,
      entityCode: l.budget.legalEntity.code,
      months,
      total: months.reduce((a, b) => a + b, 0),
    };
  });

  // ---- Comercialización ---------------------------------------------------------
  const activeLinks: PropertyPromoterLink[] = links.map((l) => ({
    id: l.id,
    unitId: l.unitId,
    unitLabel: labelByUnit.get(l.unitId) ?? "",
    promoterName: l.promoter.fullName,
    publicToken: l.publicToken,
    expiresAt: l.expiresAt,
    visitCount: l.visitCount,
    leadCount: l._count.leads,
  }));
  const leadRows: PropertyLead[] = leads.map((l) => ({
    id: l.id,
    createdAt: l.createdAt,
    name: l.name,
    email: l.email,
    phone: l.phone,
    message: l.message,
    source: l.source,
    contacted: l.contacted,
    unitLabel: labelByUnit.get(l.promoterLink.unitId) ?? "",
    promoterName: l.promoterLink.promoter.fullName,
  }));

  // ---- Directorio (contratos ordenados por fin desc: el primero es el último) --
  const byLessee = new Map<string, PropertyDirectoryRow>();
  for (const c of contracts) {
    const current = c.status === "ACTIVE" || c.status === "PENDING_RENEWAL";
    const label = labelByUnit.get(c.unitId) ?? "";
    const row = byLessee.get(c.lessee.id);
    if (!row) {
      byLessee.set(c.lessee.id, {
        lesseeId: c.lessee.id,
        legalName: c.lessee.legalName,
        contactName: c.lessee.contactName,
        rfc: c.lessee.rfc,
        email: c.lessee.email,
        phone: c.lessee.phone,
        whatsapp: c.lessee.whatsapp,
        preferredChannel: c.lessee.preferredChannel,
        isCurrent: current,
        units: label ? [label] : [],
        lastEndDate: c.endDate,
      });
    } else {
      row.isCurrent ||= current;
      if (label && !row.units.includes(label)) row.units.push(label);
    }
  }
  const directory = Array.from(byLessee.values()).sort(
    (a, b) =>
      Number(b.isCurrent) - Number(a.isCurrent) || a.legalName.localeCompare(b.legalName, "es"),
  );

  return {
    guarantees: { rows: guaranteeRows, contractsWithout, totals },
    investments,
    budget: { lines, monthly, total: monthly.reduce((a, b) => a + b, 0) },
    marketing: {
      activeLinks,
      leads: leadRows,
      promoters,
      totals: {
        visits: activeLinks.reduce((s, l) => s + l.visitCount, 0),
        leads: leadRows.length,
        pendingLeads: leadRows.filter((l) => !l.contacted).length,
      },
    },
    notifications,
    lesseeNames: Object.fromEntries(directory.map((d) => [d.lesseeId, d.legalName])),
    directory,
    generalDocuments,
  };
}
