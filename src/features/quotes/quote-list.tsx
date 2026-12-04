import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { formatMinor } from "@/domain/money/money";
import { normalizeProposal } from "@/domain/proposals/normalize";
import { cn } from "@/lib/cn";
import type { ProposalRecord } from "@/server/proposals/queries";
import { formatReceived } from "./format";

/** Where one quote opens: the venue or vendor page's Quotes tab, with that quote selected. */
export function quoteHref(base: string, candidateId: string, quoteId: string) {
  return `${base}/discover/${candidateId}?tab=quotes&quote=${quoteId}`;
}

/**
 * The quotes from one venue or vendor, as links that open each one beside the list (or in place of
 * it on a phone). Each row shows the known subtotal and never presents a partial total as the price.
 */
export function QuoteList({
  quotes,
  base,
  candidateId,
  guestCount,
  selectedId,
  label,
}: {
  quotes: readonly ProposalRecord[];
  base: string;
  candidateId: string;
  guestCount: number | null;
  selectedId: string | null;
  label: string;
}) {
  return (
    <nav aria-label={label}>
      <ul className="space-y-2" data-testid="quote-list">
        {quotes.map((q) => {
          const n = normalizeProposal(q.lines, guestCount);
          const meta = formatReceived(q.validUntil, q.receivedOn);
          const selected = q.id === selectedId;
          return (
            <li key={q.id}>
              <Link
                href={quoteHref(base, candidateId, q.id)}
                scroll={false}
                aria-current={selected ? "true" : undefined}
                className={cn(
                  "group flex min-h-11 items-center gap-3 rounded-card border bg-surface p-4 shadow-ambient-sm transition-colors",
                  selected
                    ? "border-action-emphasis bg-nav-selected-bg"
                    : "border-border-hairline hover:border-border-control",
                )}
              >
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        "font-semibold break-words",
                        selected ? "text-action-emphasis" : "text-ink",
                      )}
                    >
                      {q.title}
                    </span>
                    {q.status === "declined" && <Badge tone="neutral">Passed</Badge>}
                  </span>
                  <span className="block text-body-md">
                    {q.lines.length === 0 ? (
                      <span className="text-ink-muted">No costs entered yet</span>
                    ) : (
                      <>
                        <span className="font-semibold">
                          {formatMinor(n.requiredKnownMinor, q.currency)}
                        </span>{" "}
                        <span className="text-ink-muted">
                          {n.complete
                            ? "known total"
                            : `known so far · ${n.unknownRequiredCount} unknown`}
                        </span>
                      </>
                    )}
                  </span>
                  {meta.length > 0 && (
                    <span className="block text-body-sm text-ink-muted">{meta.join(" · ")}</span>
                  )}
                </span>
                <ChevronRight
                  aria-hidden="true"
                  className={cn(
                    "size-5 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5",
                    selected && "text-action-emphasis",
                  )}
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
