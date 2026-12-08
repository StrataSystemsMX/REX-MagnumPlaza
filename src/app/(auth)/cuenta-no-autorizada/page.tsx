import { SignOutButton } from "@clerk/nextjs";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Cuenta no autorizada" };

/**
 * Página de aterrizaje para cuentas sin acceso al panel:
 * - Sin `motivo`: la cuenta de Clerk no tiene un User vinculado en la base
 *   (requireAuth es fail-closed en producción: nunca auto-provisiona).
 * - `motivo=rol`: el usuario existe pero su rol (promotor externo, inquilino)
 *   aún no tiene portal propio — llega en Fase 4.
 */
export default async function CuentaNoAutorizadaPage({
  searchParams,
}: {
  searchParams: Promise<{ motivo?: string }>;
}) {
  const { motivo } = await searchParams;
  const byRole = motivo === "rol";

  return (
    <div className="space-y-6 text-center">
      <div className="space-y-2">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          {byRole ? "Tu rol aún no tiene acceso al panel" : "Tu cuenta no tiene acceso"}
        </h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {byRole
            ? "El portal para promotores e inquilinos todavía no está disponible. Si eres promotor, usa el enlace público que te compartió la administración; para cualquier duda, contacta al administrador."
            : "Esta cuenta no está registrada en Rex. Si crees que es un error, contacta al administrador de tu organización para que te dé de alta."}
        </p>
      </div>
      <SignOutButton redirectUrl="/sign-in">
        <Button variant="outline" className="w-full">
          Cerrar sesión
        </Button>
      </SignOutButton>
    </div>
  );
}
