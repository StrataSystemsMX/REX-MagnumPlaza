import { redirect } from "next/navigation";

// Las fianzas se ven dentro de cada inmueble (2026-12-30). Se conserva la ruta
// para ligas guardadas.
export default function FianzasPage() {
  redirect("/plazas");
}
