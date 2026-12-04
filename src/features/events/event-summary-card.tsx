import type { ReactNode } from "react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import type { DateOnly } from "@/domain/dates/date-only";
import { eventCountdown } from "@/domain/events/countdown";
import { formatEventDate } from "@/domain/events/event";

export type CardLink = { href: string; label: string };

/**
 * One event on the Events, Seating and Meals indexes. Same order on every page: name and status,
 * a quiet date line, the page's own facts, then one main action and quieter links. Each link names
 * the event for screen readers, since every card repeats the same labels.
 */
export function EventSummaryCard({
  name,
  localDate,
  today,
  kind,
  status,
  primary,
  links = [],
  children,
  testId,
}: {
  name: string;
  localDate: string | null;
  today: DateOnly;
  /** The event type, shown only when the name does not already say it. */
  kind?: string | null;
  status?: { tone: BadgeTone; label: string } | null;
  primary?: CardLink | null;
  links?: CardLink[];
  children?: ReactNode;
  testId?: string;
}) {
  const countdown = eventCountdown(localDate, today);
  const dateLine = [
    kind && kind.toLowerCase() !== name.toLowerCase() ? kind : null,
    formatEventDate(localDate) ?? "Date to be decided",
    countdown,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Card as="li" className="flex min-w-0 flex-col gap-3" data-testid={testId}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <CardTitle as="h2" className="wrap-anywhere">
          {name}
        </CardTitle>
        {status && <Badge tone={status.tone}>{status.label}</Badge>}
      </div>
      <p className="text-body-md text-ink-muted">{dateLine}</p>
      {children}
      {(primary || links.length > 0) && (
        <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 pt-1">
          {primary && (
            <ButtonLink href={primary.href} variant="outline" size="sm">
              {primary.label}
              <span className="sr-only"> for {name}</span>
            </ButtonLink>
          )}
          {links.map((link) => (
            <ButtonLink key={link.href} href={link.href} variant="quiet" size="sm">
              {link.label}
              <span className="sr-only"> for {name}</span>
            </ButtonLink>
          ))}
        </div>
      )}
    </Card>
  );
}

/** A short list of label-and-number rows, numbers lined up on the right. */
export function CountList({
  rows,
  testId,
}: {
  rows: { key: string; label: ReactNode; value: number; muted?: boolean }[];
  testId?: string;
}) {
  return (
    <dl className="divide-y divide-border-hairline text-body-md" data-testid={testId}>
      {rows.map((row) => (
        <div
          key={row.key}
          className={`flex items-baseline justify-between gap-4 py-1.5 ${row.muted ? "text-ink-muted" : ""}`}
        >
          <dt className="min-w-0 wrap-anywhere">{row.label}</dt>
          <dd className="tabular-nums font-semibold">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
