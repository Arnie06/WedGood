import { NextResponse } from "next/server";
import { z } from "zod";
import { IMAGE_MIME_TYPES } from "@/domain/design/board";
import { requireWorkspace } from "@/server/auth/workspace-guard";
import { createAdminClient, unscannedDownloadsAllowed } from "@/server/supabase/admin";
import { createUserClient } from "@/server/supabase/server";

const mimeTypes = new Set<string>(IMAGE_MIME_TYPES);
const ids = z.object({ w: z.string(), candidateId: z.uuid(), photoId: z.uuid() });
const missing = () =>
  new NextResponse(null, { status: 404, headers: { "cache-control": "no-store" } });

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ w: string; candidateId: string; photoId: string }> },
) {
  const target = ids.safeParse(await params);
  if (!target.success || !unscannedDownloadsAllowed()) return missing();
  const { w, candidateId, photoId } = target.data;
  const access = await requireWorkspace(w);
  const supabase = await createUserClient();
  const { data: candidate } = await supabase
    .from("candidates")
    .select("photo_key")
    .eq("wedding_id", access.wedding.id)
    .eq("id", candidateId)
    .is("archived_at", null)
    .maybeSingle();
  const key = candidate?.photo_key;
  if (!key || !key.endsWith(`/${photoId}`)) return missing();
  // The signed-in query above checks membership and the current candidate before privileged storage access.
  const admin = createAdminClient();
  if (!admin) return missing();
  const file = await admin.storage.from("wedding-design").download(key);
  if (file.error || !mimeTypes.has(file.data.type)) return missing();
  return new NextResponse(file.data, {
    headers: {
      "content-type": file.data.type,
      "content-disposition": "inline",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "cache-control": "private, no-store",
      "referrer-policy": "no-referrer",
    },
  });
}
