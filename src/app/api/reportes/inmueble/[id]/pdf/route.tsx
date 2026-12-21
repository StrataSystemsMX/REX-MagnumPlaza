import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { requireAuth } from "@/server/auth/get-session";
import { canExportFinancials } from "@/server/auth/permissions";
import { prisma } from "@/server/prisma/client";
import { getCadastralPayments } from "@/server/services/cadastral-queries";
import { getPropertyDetail } from "@/server/services/property-detail-queries";
import { PropertyReportPdf } from "@/server/pdf/templates/PropertyReportPdf";

/** Reporte anual de un inmueble en PDF (botón "PDF" de la ficha /plazas/[id]). */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  const { tenantId, dbUser } = await requireAuth();

  if (!(await canExportFinancials(dbUser.id))) {
    return NextResponse.json({ error: "No tienes permiso para exportar." }, { status: 403 });
  }

  const yearParam = new URL(request.url).searchParams.get("year");
  const now = new Date();
  const year = yearParam ? Number(yearParam) : now.getUTCFullYear();
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return NextResponse.json({ error: "Año inválido." }, { status: 400 });
  }

  try {
    const detail = await getPropertyDetail(id, year);
    if (!detail) {
      return NextResponse.json({ error: "Inmueble no encontrado." }, { status: 404 });
    }

    const [tenant, manager, cadastral] = await Promise.all([
      prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } }),
      prisma.legalEntity.findFirstOrThrow({
        where: { id: detail.property.managerEntity.id, tenantId },
        select: { legalName: true, rfc: true, address: true },
      }),
      getCadastralPayments({ propertyId: id }),
    ]);

    const buffer = await renderToBuffer(
      <PropertyReportPdf
        tenant={{
          name: tenant.name,
          brandLogoUrl: tenant.brandLogoUrl,
          brandPrimaryColor: tenant.brandPrimaryColor,
        }}
        billingEntity={manager}
        contactInfo={[manager.legalName, manager.rfc ? `RFC ${manager.rfc}` : null, manager.address]
          .filter(Boolean)
          .join(" · ")}
        generatedAt={now}
        detail={detail}
        cadastral={cadastral}
      />,
    );

    const slug = detail.property.name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase();

    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="reporte-${slug}-${year}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    // Detalle solo al log del servidor; mensaje genérico al cliente.
    console.error("[api/reportes/inmueble/pdf] PDF generation failed", e);
    return NextResponse.json({ error: "Error al generar el PDF." }, { status: 500 });
  }
}
