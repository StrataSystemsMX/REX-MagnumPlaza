import {
  Archive,
  Banknote,
  BarChart2,
  Building2,
  CalendarDays,
  FileBarChart,
  FileText,
  HandCoins,
  Landmark,
  LayoutDashboard,
  Target,
  TrendingDown,
  TrendingUp,
  UserSquare2,
  Users2,
} from "lucide-react";
import type { ComponentType } from "react";

export interface NavItem {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

export interface NavGroup {
  label?: string;
  items: NavItem[];
}

export const NAV_GROUPS: ReadonlyArray<NavGroup> = [
  {
    items: [
      { href: "/", label: "Dashboard", icon: LayoutDashboard },
    ],
  },
  {
    label: "Operación",
    items: [
      { href: "/plazas",      label: "Propiedades", icon: Building2 },
      { href: "/contracts",   label: "Contratos",   icon: FileText },
      { href: "/collections", label: "Cobranza",    icon: HandCoins },
      { href: "/calendario",  label: "Calendario",  icon: CalendarDays },
      // Prediales, Mantenimientos y Fianzas se ven dentro de cada inmueble.
      { href: "/promotores",  label: "Promotores",  icon: UserSquare2 },
    ],
  },
  {
    label: "Administración",
    items: [
      { href: "/ingresos",    label: "Ingresos",    icon: TrendingUp },
      { href: "/egresos",     label: "Egresos",     icon: TrendingDown },
      { href: "/nominas",     label: "Nóminas",     icon: Users2 },
      { href: "/inversiones", label: "Inversiones", icon: Landmark },
      { href: "/prestamos",   label: "Préstamos",   icon: Banknote },
    ],
  },
  {
    label: "Planeación",
    items: [
      { href: "/presupuesto",             label: "Presupuesto",         icon: Target },
      { href: "/presupuesto/comparativo", label: "Real vs Presupuesto", icon: BarChart2 },
      { href: "/cierres/anual",           label: "Cierres Anuales/Mensuales", icon: Archive },
      { href: "/reportes",                label: "Reportes",            icon: FileBarChart },
    ],
  },
];
