import React from "react";
import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import {
  DocFooter,
  DocHeader,
  type DocumentBillingEntity,
  type DocumentTenantInfo,
} from "./shared";
import type { PropertyDetail } from "@/server/services/property-detail-queries";
import { formatMXN } from "@/shared/format-currency";
import { formatDate, formatMonthShort, formatPeriodShort } from "@/shared/format-date";
import { contractStatusLabel, propertyTypeLabel } from "@/shared/i18n/enums";

export interface PropertyReportCadastralRow {
  year: number;
  totalAmount: number | null;
  paidAmount: number | null;
  dueDate: Date;
  paymentDate: Date | null;
  isPaid: boolean;
  paidByThirdPartyName: string | null;
}

interface Props {
  tenant: DocumentTenantInfo;
  billingEntity: DocumentBillingEntity;
  contactInfo: string;
  generatedAt: Date;
  detail: PropertyDetail;
  cadastral: ReadonlyArray<PropertyReportCadastralRow>;
}

function money(v: number): string {
  return Number.isFinite(v) && v !== 0 ? formatMXN(v) : "—";
}

const styles = StyleSheet.create({
  page: {
    paddingTop: 28,
    paddingBottom: 50,
    paddingHorizontal: 28,
    fontFamily: "Helvetica",
    fontSize: 8,
    color: "#1a1a1a",
    lineHeight: 1.35,
  },
  title: { fontSize: 14, fontFamily: "Helvetica-Bold", marginTop: 10 },
  subtitle: { fontSize: 8, color: "#666", marginTop: 2 },
  sectionLabel: {
    fontSize: 7.5,
    color: "#888",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginTop: 14,
    marginBottom: 4,
  },
  kpiRow: { flexDirection: "row", gap: 6, marginTop: 8 },
  kpiCard: {
    flex: 1,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 4,
    backgroundColor: "#fafafa",
  },
  kpiLabel: { fontSize: 6.5, color: "#888", marginBottom: 3, textTransform: "uppercase" },
  kpiValue: { fontSize: 11, fontFamily: "Helvetica-Bold" },
  kpiSub: { fontSize: 6.5, color: "#888", marginTop: 2 },
  headerRow: {
    flexDirection: "row",
    paddingVertical: 3,
    paddingHorizontal: 3,
    borderBottomWidth: 0.5,
    borderBottomColor: "#555",
    backgroundColor: "#f3f4f6",
    fontFamily: "Helvetica-Bold",
    fontSize: 7,
  },
  row: {
    flexDirection: "row",
    paddingVertical: 3,
    paddingHorizontal: 3,
    borderBottomWidth: 0.3,
    borderBottomColor: "#e5e7eb",
    fontSize: 7.5,
  },
  totalRow: {
    flexDirection: "row",
    paddingVertical: 3,
    paddingHorizontal: 3,
    borderTopWidth: 0.8,
    borderColor: "#555",
    backgroundColor: "#eff6ff",
    fontFamily: "Helvetica-Bold",
    fontSize: 7.5,
  },
  right: { textAlign: "right" },
  danger: { color: "#b91c1c" },
  muted: { color: "#888" },
  twoCol: { flexDirection: "row", gap: 16, alignItems: "flex-start" },
  col: { flex: 1 },
});

export function PropertyReportPdf({
  tenant,
  billingEntity,
  contactInfo,
  generatedAt,
  detail,
  cadastral,
}: Props) {
  const { property, summary, year } = detail;
  const occupancy =
    summary.totalUnits > 0 ? Math.round((summary.occupiedUnits / summary.totalUnits) * 100) : 0;
  const currentContracts = detail.contracts.filter(
    (c) => c.status === "ACTIVE" || c.status === "PENDING_RENEWAL",
  );

  return (
    <Document title={`Reporte ${property.name} ${year}`} author="Rex · by Strata Systems">
      <Page size="LETTER" style={styles.page}>
        <DocHeader tenant={tenant} billingEntity={billingEntity} />

        <Text style={styles.title}>
          {property.name} · Reporte {year}
        </Text>
        <Text style={styles.subtitle}>
          {propertyTypeLabel(property.type)}
          {property.address ? ` · ${property.address}` : ""} · Dueña {property.ownerEntity.code} ·
          Administra {property.managerEntity.code}
          {property.cadastralKey ? ` · Clave catastral ${property.cadastralKey}` : ""}
        </Text>
        <Text style={styles.subtitle}>Generado el {formatDate(generatedAt)}</Text>

        <View style={styles.kpiRow}>
          <Kpi label="Ocupación" value={`${summary.occupiedUnits}/${summary.totalUnits}`} sub={`${occupancy}%`} />
          <Kpi label="Renta contratada" value={money(summary.contractedMonthly)} sub="mensual vigente" />
          <Kpi label={`Cobrado ${year}`} value={money(summary.yearIncome)} sub="pagos recibidos" />
          <Kpi label="Adeudo vencido" value={money(summary.overdueTotal)} sub="por cobrar" />
          <Kpi
            label={`Egresos ${year}`}
            value={money(summary.yearExpenses + summary.yearPredial)}
            sub={`predial ${money(summary.yearPredial)}`}
          />
          <Kpi label={`Neto ${year}`} value={money(summary.yearNet)} sub="cobrado − egresos" />
        </View>

        {/* ------------------------------------------------------------ */}
        <Text style={styles.sectionLabel}>Flujo por mes</Text>
        <View style={styles.headerRow}>
          <Text style={{ flex: 1 }}>Mes</Text>
          <Text style={[{ flex: 1.4 }, styles.right]}>Cobrado</Text>
          <Text style={[{ flex: 1.4 }, styles.right]}>Egresos</Text>
          <Text style={[{ flex: 1.4 }, styles.right]}>Predial</Text>
          <Text style={[{ flex: 1.4 }, styles.right]}>Neto</Text>
        </View>
        {detail.months.map((m) => (
          <View key={m.month} style={styles.row} wrap={false}>
            <Text style={{ flex: 1 }}>{formatMonthShort(new Date(Date.UTC(year, m.month, 1)))}</Text>
            <Text style={[{ flex: 1.4 }, styles.right]}>{money(m.income)}</Text>
            <Text style={[{ flex: 1.4 }, styles.right]}>{money(m.expenses)}</Text>
            <Text style={[{ flex: 1.4 }, styles.right]}>{money(m.predial)}</Text>
            <Text style={[{ flex: 1.4 }, styles.right]}>{money(m.income - m.expenses - m.predial)}</Text>
          </View>
        ))}
        <View style={styles.totalRow}>
          <Text style={{ flex: 1 }}>Total</Text>
          <Text style={[{ flex: 1.4 }, styles.right]}>{money(summary.yearIncome)}</Text>
          <Text style={[{ flex: 1.4 }, styles.right]}>{money(summary.yearExpenses)}</Text>
          <Text style={[{ flex: 1.4 }, styles.right]}>{money(summary.yearPredial)}</Text>
          <Text style={[{ flex: 1.4 }, styles.right]}>{money(summary.yearNet)}</Text>
        </View>

        {/* ------------------------------------------------------------ */}
        <Text style={styles.sectionLabel}>{property.isPlaza ? "Locales" : "Espacio rentable"}</Text>
        <View style={styles.headerRow}>
          <Text style={{ flex: 0.8 }}>{property.isPlaza ? "Local" : "Inmueble"}</Text>
          <Text style={{ flex: 2.4 }}>Inquilino</Text>
          <Text style={[{ flex: 1.2 }, styles.right]}>Renta</Text>
          <Text style={[{ flex: 1.1 }, styles.right]}>Fin contrato</Text>
          <Text style={[{ flex: 1.2 }, styles.right]}>Adeudo</Text>
          <Text style={[{ flex: 1.2 }, styles.right]}>Cobrado {year}</Text>
        </View>
        {detail.units.map((u) => (
          <View key={u.id} style={styles.row} wrap={false}>
            <Text style={{ flex: 0.8 }}>{u.label}</Text>
            <Text style={[{ flex: 2.4 }, u.contract ? {} : styles.muted]}>
              {u.contract?.lesseeName ?? (u.isGroupedChild ? "Agrupado" : "Disponible")}
            </Text>
            <Text style={[{ flex: 1.2 }, styles.right]}>{money(u.contract?.monthlyAmount ?? 0)}</Text>
            <Text style={[{ flex: 1.1 }, styles.right]}>
              {u.contract ? formatDate(u.contract.endDate) : "—"}
            </Text>
            <Text style={[{ flex: 1.2 }, styles.right, u.overdueBalance > 0 ? styles.danger : {}]}>
              {money(u.overdueBalance)}
            </Text>
            <Text style={[{ flex: 1.2 }, styles.right]}>{money(u.yearIncome)}</Text>
          </View>
        ))}

        {/* ------------------------------------------------------------ */}
        {currentContracts.length > 0 ? (
          <>
            <Text style={styles.sectionLabel}>Contratos vigentes</Text>
            <View style={styles.headerRow}>
              <Text style={{ flex: 0.8 }}>{property.isPlaza ? "Local" : "Inmueble"}</Text>
              <Text style={{ flex: 2.2 }}>Inquilino</Text>
              <Text style={{ flex: 1.1 }}>Estado</Text>
              <Text style={{ flex: 1.9 }}>Vigencia</Text>
              <Text style={[{ flex: 1.1 }, styles.right]}>Renta</Text>
            </View>
            {currentContracts.map((c) => (
              <View key={c.id} style={styles.row} wrap={false}>
                <Text style={{ flex: 0.8 }}>{c.unitLabel}</Text>
                <Text style={{ flex: 2.2 }}>{c.lesseeName}</Text>
                <Text style={{ flex: 1.1 }}>{contractStatusLabel(c.status)}</Text>
                <Text style={{ flex: 1.9 }}>
                  {formatDate(c.startDate)} → {formatDate(c.endDate)}
                </Text>
                <Text style={[{ flex: 1.1 }, styles.right]}>{money(c.monthlyAmount)}</Text>
              </View>
            ))}
          </>
        ) : null}

        {/* ------------------------------------------------------------ */}
        {detail.overdueRents.length > 0 ? (
          <>
            <Text style={styles.sectionLabel}>Adeudo vencido</Text>
            <View style={styles.headerRow}>
              <Text style={{ flex: 1 }}>Periodo</Text>
              <Text style={{ flex: 0.8 }}>{property.isPlaza ? "Local" : "Inmueble"}</Text>
              <Text style={{ flex: 2.4 }}>Inquilino</Text>
              <Text style={[{ flex: 1.1 }, styles.right]}>Vence</Text>
              <Text style={[{ flex: 1.2 }, styles.right]}>Saldo</Text>
            </View>
            {detail.overdueRents.map((r) => (
              <View key={r.id} style={styles.row} wrap={false}>
                <Text style={{ flex: 1 }}>{formatPeriodShort(r.period)}</Text>
                <Text style={{ flex: 0.8 }}>{r.unitLabel}</Text>
                <Text style={{ flex: 2.4 }}>{r.lesseeName}</Text>
                <Text style={[{ flex: 1.1 }, styles.right]}>{formatDate(r.dueDate)}</Text>
                <Text style={[{ flex: 1.2 }, styles.right, styles.danger]}>{money(r.balance)}</Text>
              </View>
            ))}
            <View style={styles.totalRow}>
              <Text style={{ flex: 5.3 }}>Total vencido</Text>
              <Text style={[{ flex: 1.2 }, styles.right]}>{money(summary.overdueTotal)}</Text>
            </View>
          </>
        ) : null}

        {/* ------------------------------------------------------------ */}
        <View style={styles.twoCol} wrap={false}>
          <View style={styles.col}>
            <Text style={styles.sectionLabel}>Predial</Text>
            {cadastral.length === 0 ? (
              <Text style={styles.muted}>Sin prediales registrados.</Text>
            ) : (
              <>
                <View style={styles.headerRow}>
                  <Text style={{ flex: 0.7 }}>Año</Text>
                  <Text style={[{ flex: 1.2 }, styles.right]}>Monto</Text>
                  <Text style={[{ flex: 1.6 }, styles.right]}>Estado</Text>
                </View>
                {cadastral.slice(0, 6).map((c) => (
                  <View key={c.year} style={styles.row}>
                    <Text style={{ flex: 0.7 }}>{c.year}</Text>
                    <Text style={[{ flex: 1.2 }, styles.right]}>
                      {money(c.paidAmount ?? c.totalAmount ?? 0)}
                    </Text>
                    <Text style={[{ flex: 1.6 }, styles.right]}>
                      {c.isPaid
                        ? `Pagado ${c.paymentDate ? formatDate(c.paymentDate) : ""}`
                        : c.paidByThirdPartyName
                          ? `Paga ${c.paidByThirdPartyName}`
                          : `Vence ${formatDate(c.dueDate)}`}
                    </Text>
                  </View>
                ))}
              </>
            )}
          </View>
          <View style={styles.col}>
            <Text style={styles.sectionLabel}>Seguro</Text>
            <Text>Aseguradora: {property.insuranceProvider ?? "—"}</Text>
            <Text>Póliza: {property.insurancePolicyNumber ?? "—"}</Text>
            <Text>
              Vencimiento:{" "}
              {property.insuranceExpiresAt ? formatDate(property.insuranceExpiresAt) : "—"}
            </Text>
          </View>
        </View>

        <DocFooter contactInfo={contactInfo} />
      </Page>
    </Document>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <View style={styles.kpiCard}>
      <Text style={styles.kpiLabel}>{label}</Text>
      <Text style={styles.kpiValue}>{value}</Text>
      <Text style={styles.kpiSub}>{sub}</Text>
    </View>
  );
}
