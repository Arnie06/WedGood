import { RichNoteContent } from "@/components/ui/rich-note-content";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Ornament } from "@/components/ui/ornament";
import { formatDateOnly, isDateOnly } from "@/domain/dates/date-only";
import { EVENT_KIND_LABELS, formatEventDate, type EventKind } from "@/domain/events/event";
import { formatMinor } from "@/domain/money/money";
import type { PublicSite, SiteTemplate } from "@/domain/website/site";
import { cn } from "@/lib/cn";

const kindLabel = (kind: string) =>
  kind in EVENT_KIND_LABELS ? EVENT_KIND_LABELS[kind as EventKind] : EVENT_KIND_LABELS.other;

// Template differences are layout and tone only, built from semantic tokens.
const THEME: Record<
  SiteTemplate,
  { hero: string; section: string; align: string; ornament: boolean }
> = {
  classic: {
    hero: "text-center items-center",
    section: "",
    align: "text-center",
    ornament: true,
  },
  garden: {
    hero: "text-center items-center rounded-card bg-action-secondary-subtle px-4 py-10",
    section: "bg-surface-sunken",
    align: "text-center",
    ornament: true,
  },
  modern: {
    hero: "text-left items-start",
    section: "",
    align: "text-left",
    ornament: false,
  },
};

const outLink =
  "inline-flex min-h-11 items-center font-semibold text-action-emphasis underline underline-offset-4 break-all";

/** A date-only value as "June 11, 2027"; anything malformed is shown as given. */
const day = (iso: string) => (isDateOnly(iso) ? formatDateOnly(iso) : iso);

function Prose({ children }: { children: string }) {
  // Plain text only: React escapes it, newlines are kept visually.
  return <p className="whitespace-pre-line text-body-lg break-words">{children}</p>;
}

export type SiteViewProps = {
  site: PublicSite;
  /** Shown as a banner above the page; never part of the public output. */
  banner?: string;
  /** Present only on the invitation route: where the guest answers. */
  rsvpHref?: string;
};

/** The one renderer for the draft preview, the public page and the invitation page. */
export function SiteView({ site, banner, rsvpHref }: SiteViewProps) {
  const theme = THEME[site.template];
  const date = site.date ? formatEventDate(site.date) : null;
  return (
    <div className="mx-auto max-w-2xl space-y-8 px-4 py-8 sm:py-12">
      {banner && (
        <p
          role="note"
          className="rounded-control border border-border-control bg-surface-muted p-3 text-body-md"
        >
          {banner}
        </p>
      )}
      <header className={cn("flex flex-col gap-3", theme.hero)}>
        {theme.ornament && <Ornament />}
        <h1 className="font-serif text-headline-mobile break-words md:text-headline-lg">
          {site.title}
        </h1>
        {site.tagline && <p className="text-body-lg text-ink-muted break-words">{site.tagline}</p>}
        {(date || site.location) && (
          <p className="text-label-lg font-semibold text-ink break-words">
            {[date, site.location].filter(Boolean).join(" · ")}
          </p>
        )}
        {site.invitation && (
          <p className="text-body-md text-action-emphasis">
            Welcome, {site.invitation.label}. Here are your details.
          </p>
        )}
        {rsvpHref && (
          <ButtonLink href={rsvpHref} variant="emphasis">
            Reply to your invitation
          </ButtonLink>
        )}
      </header>

      {site.events.length > 0 && (
        <section aria-labelledby="site-events" className="space-y-3">
          <h2 id="site-events" className={cn("font-serif text-headline-sm", theme.align)}>
            {site.events.length === 1 ? "The event" : "The events"}
          </h2>
          <ul className="space-y-3">
            {site.events.map((e, i) => {
              const when = e.localDate ? formatEventDate(e.localDate) : null;
              return (
                <li key={`${e.name}-${i}`}>
                  <Card className={cn("space-y-1", theme.section)}>
                    <CardTitle as="h3">{e.name}</CardTitle>
                    <p className="text-body-md text-ink-muted">
                      {kindLabel(e.kind)}
                      {when ? ` · ${when}` : ""}
                    </p>
                    {e.when && <p className="text-body-md break-words">{e.when}</p>}
                    {e.where && <p className="text-body-md break-words">{e.where}</p>}
                    {e.notes && <RichNoteContent value={e.notes} className="text-body-md" />}
                    {e.visibility === "invited" && (
                      <p className="text-body-sm text-ink-muted">
                        Shared with invited guests only.
                      </p>
                    )}
                  </Card>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {site.story && (
        <section aria-labelledby="site-story" className="space-y-3">
          <h2 id="site-story" className={cn("font-serif text-headline-sm", theme.align)}>
            Our story
          </h2>
          <Prose>{site.story}</Prose>
        </section>
      )}

      {site.travel && (
        <section aria-labelledby="site-travel" className="space-y-3">
          <h2 id="site-travel" className={cn("font-serif text-headline-sm", theme.align)}>
            Travel and stay
          </h2>
          <Prose>{site.travel}</Prose>
        </section>
      )}

      {site.hotels && site.hotels.length > 0 && (
        <section aria-labelledby="site-hotels" className="space-y-3">
          <h2 id="site-hotels" className={cn("font-serif text-headline-sm", theme.align)}>
            Where to stay
          </h2>
          <ul className="space-y-4">
            {site.hotels.map((h, i) => (
              <Card as="li" key={`${h.name}-${i}`} className="space-y-3">
                <CardTitle as="h3">{h.name}</CardTitle>
                {h.address && <p className="text-body-md break-words">{h.address}</p>}
                {h.phone && <p className="text-body-md break-words">{h.phone}</p>}
                {h.note && <RichNoteContent value={h.note} className="text-body-md" />}
                {h.blocks.map((b, j) => (
                  <div
                    key={`${b.checkIn}-${j}`}
                    className="space-y-1 border-t border-border-hairline pt-3"
                  >
                    <p className="text-label-lg font-semibold break-words">
                      {b.label ? `${b.label}: ` : "Room block: "}
                      {day(b.checkIn)} to {day(b.checkOut)}
                    </p>
                    {b.nightlyRateMinor !== undefined && b.currency && (
                      <p className="text-body-md">
                        Group rate {formatMinor(b.nightlyRateMinor, b.currency)} a night
                      </p>
                    )}
                    {b.bookBy && (
                      <p className="text-body-md">Book by {day(b.bookBy)} to get the group rate.</p>
                    )}
                    {b.bookingCode && (
                      <p className="text-body-md break-words">
                        Booking code: <span className="font-semibold">{b.bookingCode}</span>
                      </p>
                    )}
                    {b.bookingUrl && (
                      <a
                        href={b.bookingUrl}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className={outLink}
                      >
                        Book a room at {h.name}
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    )}
                  </div>
                ))}
                {h.websiteUrl && (
                  <a
                    href={h.websiteUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className={outLink}
                  >
                    {h.name} website
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                )}
              </Card>
            ))}
          </ul>
        </section>
      )}

      {site.faq.length > 0 && (
        <section aria-labelledby="site-faq" className="space-y-3">
          <h2 id="site-faq" className={cn("font-serif text-headline-sm", theme.align)}>
            Questions
          </h2>
          <dl className="space-y-4">
            {site.faq.map((f, i) => (
              <div key={`${f.q}-${i}`} className="space-y-1">
                <dt className="text-label-lg font-semibold break-words">{f.q}</dt>
                <dd className="whitespace-pre-line text-body-md text-ink-muted break-words">
                  {f.a}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {site.registry.length > 0 && (
        <section aria-labelledby="site-registry" className="space-y-3">
          <h2 id="site-registry" className={cn("font-serif text-headline-sm", theme.align)}>
            Registry
          </h2>
          <ul className="space-y-2">
            {site.registry.map((r, i) => (
              <li key={`${r.url}-${i}`}>
                <a
                  href={r.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="inline-flex min-h-11 items-center font-semibold text-action-emphasis underline underline-offset-4 break-all"
                >
                  {r.label}
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
