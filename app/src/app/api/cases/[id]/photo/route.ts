import { readFile } from "node:fs/promises";
import path from "node:path";
import { getConfig } from "@/server/config";
import type { ApiError } from "@/shared/api";

export const runtime = "nodejs";

const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const notFound = () =>
  Response.json({ error: { code: "case_not_found", message: "Nie znaleziono sprawy" } } satisfies ApiError, { status: 404 });

/** GET /api/cases/{id}/photo: the stored, compressed JPEG of a case. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  if (!ID_PATTERN.test(id)) return notFound();
  try {
    const bytes = await readFile(path.join(getConfig().dataDir, "uploads", `${id}.jpg`));
    return new Response(new Uint8Array(bytes), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" },
    });
  } catch {
    return notFound();
  }
}
