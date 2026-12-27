"use server";

import { revalidatePath } from "next/cache";
import { requireAuth } from "@/server/auth/get-session";
import { requirePermission } from "@/server/auth/permissions";
import { prisma } from "@/server/prisma/client";
import { logAudit } from "@/server/services/audit";
import {
  deleteFile,
  extractKeyFromUrl,
  r2KeyForPropertyDocument,
  uploadFile,
} from "@/server/storage/r2";
import {
  deletePropertyDocumentSchema,
  extensionForMaintenanceDocumentMime,
  uploadPropertyDocumentSchema,
} from "@/shared/validators/document";

// Documentos generales del inmueble (escritura, planos, licencias…), distintos
// de las fotos (property-photos.ts) y de los PDFs de contrato.

export async function actionUploadPropertyDocument(
  formData: FormData,
): Promise<{ id: string; url: string; filename: string }> {
  const { tenantId, dbUser } = await requireAuth();
  await requirePermission(dbUser.id, "property.update");

  const notesRaw = formData.get("notes");
  const { propertyId, notes, file } = uploadPropertyDocumentSchema.parse({
    propertyId: formData.get("propertyId"),
    notes: typeof notesRaw === "string" ? notesRaw : undefined,
    file: formData.get("file"),
  });

  // Tenant guardrail: el inmueble debe existir en este tenant.
  await prisma.property.findFirstOrThrow({
    where: { id: propertyId, tenantId },
    select: { id: true },
  });

  const ext = extensionForMaintenanceDocumentMime(file.type);
  const key = r2KeyForPropertyDocument(tenantId, propertyId, ext);
  const buffer = Buffer.from(await file.arrayBuffer());
  const { url, backend } = await uploadFile(key, buffer, file.type);

  const doc = await prisma.document.create({
    data: {
      tenantId,
      type: "OTHER",
      filename: file.name,
      url,
      mimeType: file.type,
      sizeBytes: file.size,
      uploadedById: dbUser.id,
      notes,
      propertyId,
    },
    select: { id: true, url: true, filename: true },
  });

  await logAudit({
    tenantId,
    userId: dbUser.id,
    action: "CREATE",
    entityType: "Document",
    entityId: doc.id,
    changes: { propertyId, backend, filename: file.name, sizeBytes: file.size, notes },
  });

  revalidatePath("/plazas", "layout");
  return doc;
}

export async function actionDeletePropertyDocument(input: { documentId: string }): Promise<void> {
  const { tenantId, dbUser } = await requireAuth();
  await requirePermission(dbUser.id, "property.update");

  const { documentId } = deletePropertyDocumentSchema.parse(input);

  // Solo documentos generales del inmueble: el filtro evita borrar fotos o
  // PDFs de contrato desde aquí.
  const doc = await prisma.document.findFirstOrThrow({
    where: { id: documentId, tenantId, type: "OTHER", propertyId: { not: null } },
    select: { id: true, url: true, propertyId: true, filename: true },
  });

  const result = await prisma.document.deleteMany({ where: { id: documentId, tenantId } });
  if (result.count === 0) throw new Error("Documento no encontrado.");

  // Best-effort: si R2 falla, dejamos huérfano y seguimos.
  try {
    await deleteFile(extractKeyFromUrl(doc.url));
  } catch (err) {
    console.error("[property-documents] R2 delete failed, file may be orphaned", {
      url: doc.url,
      err,
    });
  }

  await logAudit({
    tenantId,
    userId: dbUser.id,
    action: "DELETE",
    entityType: "Document",
    entityId: documentId,
    changes: { propertyId: doc.propertyId, filename: doc.filename },
  });

  revalidatePath("/plazas", "layout");
}
