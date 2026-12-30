import Link from "next/link";
import { cn } from "@/shared/utils";

// Prediales, Mantenimientos y Fianzas no son pestañas aquí: se ven al entrar a
// cada inmueble o local (decisión de Leo, 2026-12-30).
export const PROPERTIES_TABS = [
  { key: "plazas", label: "Plazas y Locales" },
  { key: "inmuebles", label: "Inmuebles Individuales" },
] as const;

export type PropertiesTab = (typeof PROPERTIES_TABS)[number]["key"];

export function parsePropertiesTab(value: string | undefined): PropertiesTab {
  return PROPERTIES_TABS.find((t) => t.key === value)?.key ?? "plazas";
}

interface Props {
  activeTab: PropertiesTab;
}

export function PropertiesTabs({ activeTab }: Props) {
  return (
    <div className="border-b border-border">
      <nav className="-mb-px flex gap-6 overflow-x-auto">
        {PROPERTIES_TABS.map((t) => (
          <Link
            key={t.key}
            href={`/plazas?tab=${t.key}`}
            className={cn(
              "whitespace-nowrap pb-3 text-sm font-medium transition-colors border-b-2",
              activeTab === t.key
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
