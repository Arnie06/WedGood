import "server-only";
import { createHash } from "node:crypto";
import type { createAdminClient } from "@/server/supabase/admin";
import type { createUserClient } from "@/server/supabase/server";
import { friendlyDocumentError } from "./errors";

const BUCKET = "wedding-documents";

type UploadResult = { ok: true; documentId: string } | { ok: false; message: string };

/** Store previously validated bytes after a user-authorized document intent. */
export async function storeValidatedDocument(
  supabase: Awaited<ReturnType<typeof createUserClient>>,
  admin: NonNullable<ReturnType<typeof createAdminClient>>,
  {
    workspaceId,
    key,
    kind,
    title,
    bytes,
    mime,
    displayName,
  }: {
    workspaceId: string;
    key: string;
    kind: string;
    title: string;
    bytes: Uint8Array;
    mime: string;
    displayName: string | null;
  },
): Promise<UploadResult> {
  const intent = await supabase.rpc("create_document_intent", {
    p_wedding: workspaceId,
    p_kind: kind,
    p_title: title,
    p_mime: mime,
    p_bytes: bytes.byteLength,
    p_idempotency_key: key,
    ...(displayName !== null && { p_original_name: displayName }),
  });
  if (intent.error || typeof intent.data !== "string") {
    return { ok: false, message: friendlyDocumentError(intent.error ?? {}) };
  }
  const documentId = intent.data;

  // A replay can finish an attachment without writing the same file twice.
  const current = await supabase
    .from("documents")
    .select("scan_status, storage_key, checksum, archived_at")
    .eq("id", documentId)
    .single();
  if (current.error) return { ok: false, message: friendlyDocumentError({}) };
  if (current.data.scan_status === "rejected" || current.data.archived_at) {
    return { ok: false, message: "That upload was closed. Reload the page to start a new upload." };
  }
  const checksum = createHash("sha256").update(bytes).digest("hex");
  if (current.data.checksum && current.data.checksum !== checksum) {
    return {
      ok: false,
      message: "A different file was already uploaded. Reload the page to start a new upload.",
    };
  }
  if (current.data.scan_status === "pending") {
    const storageKey = current.data.storage_key;

    const stored = await admin.storage.from(BUCKET).upload(storageKey, bytes, {
      contentType: mime,
      upsert: false,
      cacheControl: "0",
    });
    if (stored.error) {
      // A retried request can find the bytes already stored while the intent is still pending.
      const existing = await admin.storage.from(BUCKET).download(storageKey);
      if (existing.error) {
        return { ok: false, message: "We couldn't store the file. Choose it again to retry." };
      }
      const existingChecksum = createHash("sha256")
        .update(new Uint8Array(await existing.data.arrayBuffer()))
        .digest("hex");
      if (existingChecksum !== checksum) {
        return {
          ok: false,
          message: "A different file was already uploaded. Reload the page to start a new upload.",
        };
      }
    }
    const done = await admin.rpc("complete_document", {
      p_document: documentId,
      p_checksum: checksum,
      p_bytes: bytes.byteLength,
    });
    if (done.error) {
      // Another request may already have completed this exact upload.
      const finished = await supabase
        .from("documents")
        .select("checksum, scan_status")
        .eq("id", documentId)
        .single();
      if (
        finished.error ||
        finished.data.checksum !== checksum ||
        !["unscanned", "clean"].includes(finished.data.scan_status)
      ) {
        return {
          ok: false,
          message: "We couldn't confirm the stored file. Choose it again to retry.",
        };
      }
    }
  }

  return { ok: true, documentId };
}
