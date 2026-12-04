import { ArrowLeft, ArrowUpRight, CircleAlert, CircleCheck } from "lucide-react";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { RichNoteContent } from "@/components/ui/rich-note-content";
import { TrayButton } from "@/components/ui/tray";
import { displayHost } from "@/domain/candidates/input";
import { formatMinor } from "@/domain/money/money";
import { normalizeProposal } from "@/domain/proposals/normalize";
import { minorToMajorInput } from "@/domain/wedding/settings";
import { DiscoveryFiles } from "@/features/discover/discovery-files";
import { cn } from "@/lib/cn";
import { addProposalLine, updateProposal, updateProposalLine } from "@/server/proposals/actions";
import type { ProposalRecord } from "@/server/proposals/queries";
import {
  completenessLabel,
  formatReceived,
  lineAmountLabel,
  lineBasisLabel,
  modeLabel,
  warningLabels,
} from "./format";
import { LineForm, type LineFormDefaults } from "./line-form";
import { ProposalForm } from "./proposal-form";
import { ArchiveProposalForm, ProposalStatusForm, RemoveLineForm } from "./quote-actions";

const EMPTY_LINE: LineFormDefaults = {
  description: "",
  costMode: "fixed",
  amount: "",
  quantity: "",
  minQty: "",
  maxQty: "",
  ratePercent: "",
  percentBase: "no",
  requirement: "required",
  certainty: "quoted",
  includedIn: "",
  evidence: "",
};

/**
 * One quote, open on the Quotes tab of its venue or vendor: what's known so far, every cost line with
 * how it was worked out, and the quote's files. A record of what the couple was told; nothing here
 * books anything or counts as money owed.
 */
export function QuoteDetail({
  workspaceId,
  candidateId,
  quote,
  guestCount,
  canManage,
  canManageFiles,
  bookHref,
  listHref,
}: {
  workspaceId: string;
  candidateId: string;
  quote: ProposalRecord;
  guestCount: number | null;
  canManage: boolean;
  canManageFiles: boolean;
  /** Set only when this quote can become a booking right now. */
  bookHref: string | null;
  /** Back to the list on a phone, where the list and the open quote don't fit side by side. */
  listHref: string;
}) {
  const currency = quote.currency;
  const norm = normalizeProposal(quote.lines, guestCount);
  const byId = new Map(quote.lines.map((l) => [l.id, l]));
  const meta = formatReceived(quote.validUntil, quote.receivedOn);
  const parents = quote.lines
    .filter(
      (l) => l.costMode === "fixed" || l.costMode === "per_guest" || l.costMode === "quantity",
    )
    .map((l) => ({ id: l.id, description: l.description }));
  const lineDefaults = (l: ProposalRecord["lines"][number]): LineFormDefaults => ({
    description: l.description,
    costMode: l.costMode,
    amount: minorToMajorInput(l.amountMinor, currency),
    quantity: l.quantity?.toString() ?? "",
    minQty: l.minQty?.toString() ?? "",
    maxQty: l.maxQty?.toString() ?? "",
    ratePercent: l.rateBp === null ? "" : String(l.rateBp / 100),
    percentBase: l.percentBase ? "yes" : "no",
    requirement: l.required ? "required" : "optional",
    certainty: l.certainty,
    includedIn: l.includedInLineId ?? "",
    evidence: l.evidence ?? "",
  });
  const hiddenLine = { workspaceId, version: String(quote.version) };
  const hasLines = quote.lines.length > 0;

  const addCost = canManage && (
    <TrayButton
      label="Add a cost"
      title="Add a cost"
      size="sm"
      description="Add each line from the quote. Anything you don't know yet can stay blank and will show as unknown."
      openOnParam="addCost"
    >
      <LineForm
        action={addProposalLine}
        currency={currency}
        defaults={EMPTY_LINE}
        hidden={{ ...hiddenLine, proposalId: quote.id, idempotencyKey: randomUUID() }}
        parents={parents}
        submitLabel="Add this cost"
        pendingLabel="Adding…"
        rotateKey
      />
    </TrayButton>
  );

  return (
    <Card
      as="section"
      aria-labelledby="quote-title"
      className="min-w-0 space-y-6"
      data-testid="quote-detail"
    >
      <Link
        href={listHref}
        scroll={false}
        className="-mt-2 inline-flex min-h-11 items-center gap-1.5 text-label-lg font-semibold text-action-emphasis lg:hidden"
      >
        <ArrowLeft aria-hidden="true" className="size-4" /> All quotes
      </Link>

      <header className="space-y-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3
              id="quote-title"
              className="min-w-0 font-serif text-headline-sm wrap-anywhere md:text-headline-md"
            >
              {quote.title}
            </h3>
            {quote.status === "declined" && <Badge tone="neutral">Passed</Badge>}
          </div>
          {meta.length > 0 && <p className="text-body-sm text-ink-muted">{meta.join(" · ")}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {addCost}
          {canManage && (
            <TrayButton
              label="Edit quote"
              variant="outline"
              size="sm"
              title="Edit quote"
              description={quote.title}
            >
              <ProposalForm
                action={updateProposal}
                submitLabel="Save details"
                pendingLabel="Saving…"
                defaults={{
                  title: quote.title,
                  receivedOn: quote.receivedOn ?? "",
                  validUntil: quote.validUntil ?? "",
                  sourceUrl: quote.sourceUrl ?? "",
                  notes: quote.notes ?? "",
                }}
                hidden={{ workspaceId, proposalId: quote.id, version: String(quote.version) }}
              />
              <div className="flex flex-col gap-3 border-t border-border-hairline pt-4">
                <ProposalStatusForm
                  workspaceId={workspaceId}
                  proposalId={quote.id}
                  version={quote.version}
                  status={quote.status}
                />
                <ArchiveProposalForm
                  workspaceId={workspaceId}
                  candidateId={candidateId}
                  proposalId={quote.id}
                  version={quote.version}
                />
              </div>
            </TrayButton>
          )}
          {quote.sourceUrl && (
            <a
              href={quote.sourceUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-block max-w-full px-2 py-3 text-label-lg font-semibold wrap-anywhere text-action-emphasis underline underline-offset-4"
            >
              Open the quote ({displayHost(quote.sourceUrl)})
              <ArrowUpRight aria-hidden="true" className="ml-1 inline size-4 align-[-0.125em]" />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
        </div>
      </header>

      <div
        className="space-y-3 rounded-card border border-border-hairline bg-surface-muted p-4 sm:p-5"
        aria-labelledby="quote-total-label"
        role="group"
      >
        <p id="quote-total-label" className="text-label-md font-semibold text-ink-muted uppercase">
          {norm.complete && hasLines ? "Known total" : "Known so far"}
        </p>
        <p className="font-serif text-headline-md leading-none" data-testid="known-total">
          {formatMinor(norm.requiredKnownMinor, currency)}
          {!norm.complete && <span className="font-sans text-body-md text-ink-muted"> so far</span>}
        </p>
        <p
          className={cn(
            "flex items-start gap-2 text-body-md",
            norm.complete && hasLines ? "text-status-confirmed-fg" : "text-ink",
          )}
        >
          {norm.complete && hasLines ? (
            <CircleCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          ) : (
            <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-ink-muted" />
          )}
          <span data-testid="completeness">{completenessLabel(norm)}</span>
        </p>
        {(norm.requiredEstimatedMinor > 0 || norm.optionalKnownMinor > 0) && (
          <ul className="space-y-1 text-body-md text-ink-muted">
            {norm.requiredEstimatedMinor > 0 && (
              <li>
                {formatMinor(norm.requiredEstimatedMinor, currency)} of that is your own estimate,
                not a quoted price.
              </li>
            )}
            {norm.optionalKnownMinor > 0 && (
              <li>Optional add-ons would add {formatMinor(norm.optionalKnownMinor, currency)}.</li>
            )}
          </ul>
        )}
        <p className="border-t border-border-hairline pt-3 text-body-sm text-ink-muted">
          {guestCount === null
            ? "Per-guest costs need a guest count. Set one in event settings."
            : `Per-guest costs use your guest target of ${guestCount}.`}{" "}
          This is a record of what you were told, not a booking or an amount you owe.
        </p>
      </div>

      <section aria-labelledby="quote-costs-heading" className="space-y-3" id="quote-costs">
        <h4 id="quote-costs-heading" className="scroll-mt-20 text-label-lg font-semibold">
          Costs
          {hasLines && <span className="font-normal text-ink-muted"> ({quote.lines.length})</span>}
        </h4>
        {!hasLines ? (
          <div className="space-y-3 rounded-card border border-dashed border-border-control p-4">
            <p className="text-body-md text-ink-muted">
              No costs yet. Add each line from the quote. Anything you don&apos;t know yet can stay
              blank and will show as unknown.
            </p>
          </div>
        ) : (
          <ul className="record-list">
            {norm.lines.map((n) => {
              const l = byId.get(n.id);
              if (!l) return null;
              const parent = l.includedInLineId ? byId.get(l.includedInLineId) : undefined;
              const warnings = warningLabels(n, l);
              const quiet = n.state === "unknown" || n.state === "included";
              return (
                <li key={l.id} className="space-y-1.5 p-4" data-testid="quote-line">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <h5 className="min-w-0 font-semibold break-words">{l.description}</h5>
                    <p
                      className={cn(
                        "font-semibold whitespace-nowrap",
                        quiet && "font-normal text-ink-muted",
                      )}
                      data-testid="line-amount"
                    >
                      {lineAmountLabel(n, currency)}
                    </p>
                  </div>
                  <p className="text-body-sm text-ink-muted">
                    {modeLabel(l.costMode)} ·{" "}
                    {lineBasisLabel(l, n, currency, parent?.description ?? null)}
                  </p>
                  {(!l.required ||
                    l.certainty === "estimated" ||
                    n.state === "unknown" ||
                    n.state === "partial") && (
                    <p className="flex flex-wrap gap-2">
                      {!l.required && <Badge tone="neutral">Optional</Badge>}
                      {l.certainty === "estimated" && <Badge tone="pending">Your estimate</Badge>}
                      {n.state === "unknown" && <Badge tone="pending">Unknown</Badge>}
                      {n.state === "partial" && <Badge tone="pending">Incomplete</Badge>}
                    </p>
                  )}
                  {warnings.map((m) => (
                    <p key={m} className="text-body-sm text-ink-muted">
                      {m}
                    </p>
                  ))}
                  {l.evidence && (
                    <div className="text-body-sm text-ink-muted">
                      Source: <RichNoteContent value={l.evidence} className="inline" />
                    </div>
                  )}
                  {canManage && (
                    <TrayButton
                      triggerStyle="link"
                      label="Edit"
                      ariaLabel={`Edit ${l.description}`}
                      title="Edit cost"
                      description={l.description}
                    >
                      <LineForm
                        action={updateProposalLine}
                        currency={currency}
                        defaults={lineDefaults(l)}
                        hidden={{ ...hiddenLine, lineId: l.id }}
                        parents={parents.filter((p) => p.id !== l.id)}
                        submitLabel="Save changes"
                        pendingLabel="Saving…"
                      />
                      <div className="border-t border-border-hairline pt-4">
                        <RemoveLineForm
                          workspaceId={workspaceId}
                          lineId={l.id}
                          version={quote.version}
                          name={l.description}
                        />
                      </div>
                    </TrayButton>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {quote.notes && (
        <section aria-labelledby="quote-notes-heading" className="space-y-2">
          <h4 id="quote-notes-heading" className="text-label-lg font-semibold">
            Notes
          </h4>
          <div className="text-body-md wrap-anywhere text-ink-muted">
            <RichNoteContent value={quote.notes} />
          </div>
        </section>
      )}

      {canManageFiles && (
        <div className="border-t border-border-hairline pt-5">
          <DiscoveryFiles
            workspaceId={workspaceId}
            target={{ kind: "proposal", id: quote.id }}
            headingLevel={4}
          />
        </div>
      )}

      {bookHref && (
        <section
          aria-labelledby="quote-book-heading"
          className="space-y-2 rounded-card border border-border-hairline bg-surface-muted p-4"
        >
          <h4 id="quote-book-heading" className="text-label-lg font-semibold">
            Ready to book?
          </h4>
          <p className="text-body-md text-ink-muted">
            Choosing this quote doesn&apos;t book anything. When you&apos;ve signed, record the
            booking so it counts as a commitment.
          </p>
          <ButtonLink href={bookHref} variant="secondary" size="sm">
            Record a booking from this quote
          </ButtonLink>
        </section>
      )}
    </Card>
  );
}
