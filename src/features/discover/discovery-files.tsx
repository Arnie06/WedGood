import { FileText } from "lucide-react";
import { TrayButton } from "@/components/ui/tray";
import { ALLOWED_MIME_TYPES, DOCUMENT_KIND_LABELS, formatBytes } from "@/domain/documents/validate";
import { AttachExistingDocumentForm, UploadForm } from "@/features/documents/document-forms";
import { loadDocuments } from "@/server/documents/queries";
import { createAdminClient, unscannedDownloadsAllowed } from "@/server/supabase/admin";

export async function DiscoveryFiles({
  workspaceId,
  target,
  quotes = [],
  headingLevel = 2,
}: {
  workspaceId: string;
  target: { kind: "candidate" | "proposal"; id: string };
  quotes?: readonly { id: string; title: string }[];
  /** Deeper when the section sits inside another one, such as an open quote on the Quotes tab. */
  headingLevel?: 2 | 3 | 4;
}) {
  const Heading = headingLevel === 4 ? "h4" : headingLevel === 3 ? "h3" : "h2";
  const { documents, links } = await loadDocuments(workspaceId);
  const quoteNames = new Map(quotes.map(({ id, title }) => [id, title]));
  const activeDocuments = documents.filter((document) => !document.archived);
  const directIds = new Set(
    links
      .filter((link) => link.targetType === target.kind && link.targetId === target.id)
      .map((link) => link.documentId),
  );
  const quoteAttachments = new Map(
    links
      .filter((link) => link.targetType === "proposal" && quoteNames.has(link.targetId))
      .map((link) => [link.documentId, quoteNames.get(link.targetId)]),
  );
  const attached = activeDocuments.filter(
    ({ id }) => directIds.has(id) || quoteAttachments.has(id),
  );
  const available = activeDocuments.filter(
    ({ id }) => !directIds.has(id) && !quoteAttachments.has(id),
  );
  const canUpload = createAdminClient() !== null;
  const canDownloadUnscanned = unscannedDownloadsAllowed();
  const isQuote = target.kind === "proposal";
  const uploadLabel = isQuote ? "Upload a quote file" : "Upload a file";
  const targetKey = `${target.kind}:${target.id}`;
  const library = `/app/${workspaceId}/plan/documents`;

  return (
    <section aria-labelledby="files-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading
          id="files-heading"
          className={
            headingLevel > 2
              ? "scroll-mt-20 text-label-lg font-semibold"
              : "scroll-mt-20 font-serif text-headline-sm"
          }
        >
          {isQuote ? "Quote files" : "Files"}
        </Heading>
        <div className="flex flex-wrap items-center gap-2">
          {canUpload && (
            <TrayButton label={uploadLabel} title={uploadLabel} variant="outline" size="sm">
              <UploadForm
                workspaceId={workspaceId}
                fixedLink={targetKey}
                accept={ALLOWED_MIME_TYPES.join(",")}
              />
            </TrayButton>
          )}
          {available.length > 0 && (
            <TrayButton
              label="Attach existing file"
              title="Attach existing file"
              variant="outline"
              size="sm"
            >
              <AttachExistingDocumentForm
                workspaceId={workspaceId}
                target={targetKey}
                documents={available}
              />
            </TrayButton>
          )}
        </div>
      </div>
      {attached.length === 0 ? (
        <p className="text-body-md text-ink-muted">
          {canUpload
            ? isQuote
              ? "No files attached to this quote yet."
              : "Keep brochures, menus, floor plans and contracts here."
            : "Private file uploads are unavailable on this server."}
        </p>
      ) : (
        <ul className="record-list">
          {attached.map((document) => (
            <li key={document.id} className="flex items-start gap-3 px-3 py-2">
              <FileText aria-hidden="true" className="mt-1 size-5 shrink-0 text-ink-muted" />
              <div className="min-w-0 flex-1">
                {canDownloadUnscanned || document.scanStatus === "clean" ? (
                  <a
                    href={`${library}/${document.id}/download`}
                    download
                    className="inline-flex min-h-11 items-center font-semibold wrap-anywhere text-action-emphasis underline underline-offset-4"
                  >
                    {document.title}
                  </a>
                ) : (
                  <p className="font-semibold wrap-anywhere">{document.title}</p>
                )}
                <p className="text-body-sm text-ink-muted wrap-anywhere">
                  {[
                    DOCUMENT_KIND_LABELS[document.kind],
                    formatBytes(document.bytes),
                    quoteAttachments.get(document.id),
                    document.scanStatus === "unscanned" && !canDownloadUnscanned
                      ? "Download pending a malware scan"
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
