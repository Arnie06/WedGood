import "server-only";
import { randomUUID } from "node:crypto";
import type { CandidateKind } from "@/domain/candidates/categories";
import type { ImageMime } from "@/domain/design/board";
import { parseLookupUrl } from "@/domain/links/url";
import { fetchPublicPhoto } from "@/server/links/fetch-page";
import { lookupLimiter } from "@/server/links/rate-limit";
import { createAdminClient } from "@/server/supabase/admin";
import type { createUserClient } from "@/server/supabase/server";
import { friendlyCandidateError } from "./errors";

type UserClient = Awaited<ReturnType<typeof createUserClient>>;
type PhotoTarget = { workspaceId: string; candidateId: string; version: number };
type Image = { bytes: Uint8Array; mime: ImageMime };
const BUCKET = "wedding-design";

/** Call after checking the member's vendor-management capability. */
export function readCandidatePresentation(client: UserClient, target: PhotoTarget) {
  return client
    .from("candidates")
    .select("kind, source_url, photo_key")
    .eq("wedding_id", target.workspaceId)
    .eq("id", target.candidateId)
    .eq("version", target.version)
    .is("archived_at", null)
    .maybeSingle();
}

export async function writeCandidatePresentation(
  client: UserClient,
  target: PhotoTarget & { kind: CandidateKind },
  options: { image?: Image; remove?: boolean; category?: string; fillEmpty?: boolean },
): Promise<string | null> {
  const { workspaceId, candidateId, version, kind } = target;
  const storage =
    options.image || options.remove ? createAdminClient()?.storage.from(BUCKET) : undefined;
  const photoId = options.image ? randomUUID() : undefined;
  const key = photoId && `${workspaceId}/${kind}s/${candidateId}/${version}/${photoId}`;
  if (options.image && key) {
    if (!storage) return "Private image storage is unavailable.";
    const stored = await storage.upload(key, options.image.bytes, {
      contentType: options.image.mime,
      upsert: false,
    });
    if (stored.error) return "The photo could not be saved. Try again.";
  }

  const { data: retiredKey, error } = await client.rpc("update_candidate_presentation", {
    p_wedding: workspaceId,
    p_candidate: candidateId,
    p_expected_version: version,
    ...(options.category !== undefined && {
      p_update_category: true,
      p_category: options.category,
    }),
    ...(photoId && { p_photo: photoId }),
    ...(options.remove && { p_remove_photo: true }),
    ...(options.fillEmpty && { p_fill_empty: true }),
  });
  if (error) {
    // An interrupted response can mask a commit. Delete the new upload only on a confirmed rollback.
    if (key && ["22023", "28000", "42501", "55000"].includes(error.code)) {
      await storage?.remove([key]);
    }
    return friendlyCandidateError(error);
  }
  if (retiredKey) await storage?.remove([retiredKey]);
  return null;
}

/** The caller supplies the URL and version from a successful save or a scoped candidate read. */
export async function importCandidatePhoto(
  client: UserClient,
  actorId: string,
  target: PhotoTarget & { kind: CandidateKind; sourceUrl: string },
): Promise<string | null> {
  if (!createAdminClient()) return "Private image storage is unavailable.";
  const parsed = parseLookupUrl(target.sourceUrl);
  if (!parsed.ok) return "Use a public website address or upload a photo.";
  if (!lookupLimiter.take(actorId)) return "Please wait a minute before trying another website.";
  const image = await fetchPublicPhoto(parsed.url);
  if (!image) return "No usable photo found on that website. You can upload one instead.";
  return writeCandidatePresentation(client, target, { image, fillEmpty: true });
}
