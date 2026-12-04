import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, Award, Info, MoveHorizontal, TriangleAlert, X } from "lucide-react";
import { WorkspacePageHeading } from "@/components/shell/workspace-page-heading";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { CollectionPhoto } from "@/components/ui/collection-photo";
import { RichNoteContent } from "@/components/ui/rich-note-content";
import { categoryLabel, type CandidateKind } from "@/domain/candidates/categories";
import { availabilityLabel, displayHost } from "@/domain/candidates/input";
import { planningFit } from "@/domain/candidates/planning-fit";
import {
  allSame,
  bestIds,
  lowestPrice,
  parseSideBySideIds,
  sideBySideQuery,
  SIDE_BY_SIDE_MAX,
  SIDE_BY_SIDE_MIN,
} from "@/domain/candidates/side-by-side";
import { formatMinor } from "@/domain/money/money";
import { plainNote } from "@/domain/notes/rich-notes";
import { stageLabel, stageTone } from "@/domain/proposals/stages";
import {
  formatTenths,
  rankVenues,
  SCORE_CATEGORIES,
  SCORE_LABELS,
  weightedScore,
} from "@/domain/venues/scorecard";
import { shortDate } from "@/features/plan/format";
import { cn } from "@/lib/cn";
import { requireWorkspace } from "@/server/auth/workspace-guard";
import { loadCandidates, type CandidateRecord } from "@/server/candidates/queries";
import { unscannedDownloadsAllowed } from "@/server/supabase/admin";
import { loadWeddingSettings } from "@/server/workspace/queries";
import { DifferencesScope } from "./differences-toggle";
import { displayLocation, priceLabel } from "./format";

export type SideBySidePageProps = {
  params: Promise<{ w: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** One cell: what to show, and plain text used to decide whether a row differs. */
type Cell = { node: ReactNode; text: string };
type Row = {
  key: string;
  label: string;
  hint?: string;
  cells: Cell[];
  /** Picks holding the best known value in this row, and what the mark says. */
  best?: { ids: Set<string>; label: string };
};
type Section = { key: string; title: string; rows: Row[] };

const link =
  "font-semibold text-action-emphasis underline decoration-1 underline-offset-4 hover:decoration-2";
const muted = (text: string): Cell => ({
  node: <span className="text-ink-muted">{text}</span>,
  text,
});
const plain = (text: string): Cell => ({ node: text, text });

export async function SideBySide({
  params,
  searchParams,
  kind,
}: SideBySidePageProps & { kind: CandidateKind }) {
  const access = await requireWorkspace((await params).w);
  const base = `/app/${access.wedding.id}`;
  const listPath = `${base}/discover/${kind}s`;
  const comparePath = `${listPath}/compare`;
  const noun = kind === "venue" ? "venue" : "vendor";
  const [settings, candidates, query] = await Promise.all([
    loadWeddingSettings(access.wedding.id),
    loadCandidates(access.wedding.id),
    searchParams,
  ]);
  // Only this wedding's non-archived candidates of this kind can appear, whatever the URL says.
  const byId = new Map(candidates.filter((c) => c.kind === kind).map((c) => [c.id, c]));
  const picks = parseSideBySideIds(query.ids)
    .map((id) => byId.get(id))
    .filter((c): c is CandidateRecord => c !== undefined);
  const ids = picks.map((c) => c.id);
  const changeHref = ids.length ? `${listPath}?picked=${ids.join(",")}` : listPath;

  const heading = (
    <WorkspacePageHeading
      title={kind === "venue" ? "Compare venues" : "Compare vendors"}
      description="Side by side, from what you've saved. Anything not entered stays unknown."
      actions={
        <Link href={changeHref} className={buttonClasses({ variant: "outline", size: "sm" })}>
          <ArrowLeft aria-hidden="true" className="size-4" />
          {ids.length < SIDE_BY_SIDE_MAX ? `Add or change ${noun}s` : `Change ${noun}s`}
        </Link>
      }
    />
  );

  if (picks.length < SIDE_BY_SIDE_MIN) {
    return (
      <div className="space-y-6">
        {heading}
        <Card>
          <CardTitle>
            {picks.length === 0
              ? `Pick ${noun}s to compare`
              : `Pick one more ${noun} to compare with ${picks[0]!.name}`}
          </CardTitle>
          <p className="mt-2 text-body-md text-ink-muted">
            Tick {SIDE_BY_SIDE_MIN} to {SIDE_BY_SIDE_MAX} {noun}s on your list, then choose Compare.
            {byId.size < SIDE_BY_SIDE_MIN &&
              ` You have ${byId.size === 0 ? "no" : "only one"} saved ${noun}${byId.size === 0 ? "s" : ""} so far.`}
          </p>
          <p className="mt-4">
            <Link href={changeHref} className={buttonClasses({ size: "sm" })}>
              Go to {noun}s
            </Link>
          </p>
        </Card>
      </div>
    );
  }

  const currency = settings.baseCurrency;
  const weights = settings.venueScoreWeights;
  const target = settings.targetGuestCount;
  const targets = { ...settings, regions: settings.planningPreferences.regions };
  const photoPreviews = unscannedDownloadsAllowed();
  const ranks = rankVenues(
    [...byId.values()].map((c) => ({ id: c.id, scores: c.scores })),
    weights,
  );
  const removeHref = (id: string) => {
    const rest = ids.filter((x) => x !== id);
    return `${comparePath}?${sideBySideQuery(rest)}`;
  };

  // ---- Rows ---------------------------------------------------------------------------------
  const cost = lowestPrice(picks, currency);
  const priceRow: Row = {
    key: "price",
    label: "Price",
    cells: picks.map((c) => {
      const label = priceLabel(c.priceMinor, c.priceBasis, c.priceCurrency ?? currency);
      if (!label) return muted("Not entered");
      // A per-guest price is multiplied out for context only, and says it is an estimate.
      const estimate =
        c.priceBasis === "per_guest" &&
        c.priceMinor !== null &&
        target !== null &&
        target > 0 &&
        (c.priceCurrency ?? currency) === currency
          ? `About ${formatMinor(c.priceMinor * target, currency)} for ${target} guests (estimate)`
          : null;
      return {
        node: (
          <>
            <span className="font-semibold tabular-nums">{label}</span>
            {estimate && <span className="block text-body-sm text-ink-muted">{estimate}</span>}
          </>
        ),
        text: label,
      };
    }),
    ...(cost.status === "marked" && { best: { ids: cost.ids, label: "Lowest price" } }),
    ...(cost.status === "not_comparable" && {
      hint: "Quoted on different bases or currencies, so none is marked lowest.",
    }),
  };
  const pricingNotes: Row = {
    key: "pricing-notes",
    label: "Pricing details",
    cells: picks.map((c) =>
      c.pricingDisplay
        ? {
            node: <RichNoteContent value={c.pricingDisplay} className="line-clamp-6" />,
            text: plainNote(c.pricingDisplay),
          }
        : muted("Not entered"),
    ),
  };

  const fitRow: Row = {
    key: "fit",
    label: "Fit with your plans",
    hint: "Checks your preferred region, guest target and overall budget.",
    cells: picks.map((c) => {
      const fit = planningFit(c, targets);
      if (fit.checks.length === 0) return muted("Set targets to check");
      const headline = fit.capacityShort
        ? "Below guest target"
        : fit.score === null
          ? "Unknown"
          : `${fit.score}% match`;
      return {
        node: (
          <>
            <span
              className={cn(
                "font-semibold",
                fit.capacityShort && "inline-flex items-center gap-1 text-status-danger-fg",
              )}
            >
              {fit.capacityShort && <TriangleAlert aria-hidden="true" className="size-4" />}
              {headline}
            </span>
            <ul className="mt-1 space-y-0.5 text-body-sm text-ink-muted">
              {fit.checks.map((check) => (
                <li key={check.label}>
                  <span className="font-semibold text-ink">{check.label}:</span>{" "}
                  {check.state === "match" ? "Yes" : check.state === "miss" ? "No" : "Unknown"}
                </li>
              ))}
            </ul>
          </>
        ),
        text: `${headline} ${fit.checks.map((c) => c.state).join(",")}`,
      };
    }),
    best: {
      ids: bestIds(
        picks.map((c) => {
          const fit = planningFit(c, targets);
          return { id: c.id, value: fit.score };
        }),
        "high",
      ),
      label: "Best fit",
    },
  };

  const contactRows: Row[] = [
    {
      key: "contact",
      label: "Contact",
      cells: picks.map((c) => (c.contactName ? plain(c.contactName) : muted("Not entered"))),
    },
    {
      key: "email",
      label: "Email",
      cells: picks.map((c) => {
        const email = c.contactEmail ?? c.generalEmail;
        return email
          ? {
              node: (
                <a href={`mailto:${email}`} className={cn(link, "wrap-anywhere")}>
                  {email}
                </a>
              ),
              text: email,
            }
          : muted("Not entered");
      }),
    },
  ];

  const researchRows: Row[] = [
    {
      key: "source",
      label: "Source",
      cells: picks.map((c) =>
        c.sourceUrl
          ? {
              node: (
                <>
                  <a
                    href={c.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className={cn(link, "wrap-anywhere")}
                  >
                    {displayHost(c.sourceUrl)}
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                  <span className="block text-body-sm text-ink-muted">
                    {c.sourceCheckedOn
                      ? `Checked ${shortDate(c.sourceCheckedOn)}`
                      : "Not checked yet"}
                  </span>
                </>
              ),
              text: c.sourceUrl,
            }
          : muted("Entered by you"),
      ),
    },
    {
      key: "notes",
      label: "Your notes",
      cells: picks.map((c) =>
        c.notes
          ? {
              node: <RichNoteContent value={c.notes} className="line-clamp-6" />,
              text: plainNote(c.notes),
            }
          : muted("No notes"),
      ),
    },
  ];

  const overview: Row[] = [
    {
      key: "stage",
      label: "Progress",
      cells: picks.map((c) => ({
        node:
          c.stage === "saved" ? (
            <span className="text-ink-muted">Saved</span>
          ) : (
            <Badge tone={stageTone(c.stage)}>{stageLabel(c.stage)}</Badge>
          ),
        text: c.stage,
      })),
    },
    kind === "venue"
      ? {
          key: "category",
          label: "Type of venue",
          cells: picks.map((c) => (c.venueCategory ? plain(c.venueCategory) : muted("Not set"))),
        }
      : {
          key: "category",
          label: "What they do",
          cells: picks.map((c) => plain(categoryLabel(c.category))),
        },
    {
      key: "location",
      label: "Location",
      cells: picks.map((c) =>
        c.location ? plain(displayLocation(c.location)) : muted("Not entered"),
      ),
    },
    ...(kind === "venue"
      ? [
          {
            key: "availability",
            label: "Your date",
            cells: picks.map((c) => {
              const label = availabilityLabel(c.availability);
              return {
                node: (
                  <>
                    <span
                      className={cn(
                        c.availability === "available" && "font-semibold text-action-secondary",
                        c.availability === "unavailable" && "font-semibold text-status-danger-fg",
                        c.availability === null && "text-ink-muted",
                      )}
                    >
                      {label}
                    </span>
                    {c.availabilityNote && (
                      <span className="block text-body-sm text-ink-muted">
                        {c.availabilityNote}
                      </span>
                    )}
                  </>
                ),
                text: `${label} ${c.availabilityNote ?? ""}`,
              };
            }),
          },
        ]
      : []),
  ];

  const count = (value: number | null, unit: string): Cell =>
    value === null ? muted("Not entered") : plain(`${value} ${unit}`);
  const capacity: Row[] = [
    {
      key: "seated",
      label: "Seated dinner",
      ...(target !== null && target > 0 && { hint: `Your guest target is ${target}.` }),
      cells: picks.map((c) => {
        if (c.seatedCapacity === null) return muted("Not entered");
        const short = target !== null && target > 0 && c.seatedCapacity < target;
        return {
          node: (
            <>
              <span className="tabular-nums">{c.seatedCapacity} guests</span>
              {short && (
                <span className="mt-0.5 flex items-center gap-1 text-body-sm font-semibold text-status-danger-fg">
                  <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
                  {target - c.seatedCapacity} short of your target
                </span>
              )}
            </>
          ),
          text: String(c.seatedCapacity),
        };
      }),
      best: {
        ids: bestIds(
          picks.map((c) => ({ id: c.id, value: c.seatedCapacity })),
          "high",
        ),
        label: "Most seats",
      },
    },
    {
      key: "ceremony",
      label: "Ceremony",
      cells: picks.map((c) => count(c.ceremonyCapacity, "guests")),
    },
    {
      key: "max",
      label: "Most guests allowed",
      cells: picks.map((c) => count(c.maxGuests, "guests")),
    },
  ];

  const scored = picks.map((c) => ({ c, score: weightedScore(c.scores, weights) }));
  const scoreRows: Row[] = [
    {
      key: "score",
      label: "Overall score",
      hint: "Weighted by what matters most to you.",
      cells: scored.map(({ c, score }) => {
        if (score.tenths === null) return muted("Not rated yet");
        const rank = ranks.get(c.id);
        return {
          node: (
            <>
              <span className="font-serif text-headline-sm tabular-nums">
                {formatTenths(score.tenths)}
              </span>
              <span className="text-ink-muted"> / 5</span>
              <span className="block text-body-sm text-ink-muted">
                {!score.complete
                  ? `${score.rated} of ${score.counted} rated`
                  : rank && rank.of > 1
                    ? `#${rank.rank} of ${rank.of} rated venues`
                    : "All categories rated"}
              </span>
            </>
          ),
          text: `${score.tenths}`,
        };
      }),
      // Only complete scores rest on the same weights, so only they can be marked best.
      best: {
        ids: bestIds(
          scored.map(({ c, score }) => ({
            id: c.id,
            value: score.complete ? score.points : null,
          })),
          "high",
        ),
        label: "Top score",
      },
    },
    ...SCORE_CATEGORIES.filter((cat) => weights[cat.key] > 0).map((cat): Row => ({
      key: `score-${cat.key}`,
      label: cat.label,
      hint: `Counts ${weights[cat.key]}%`,
      cells: picks.map((c) => {
        const value = c.scores[cat.key];
        if (value === null) return muted("Not rated");
        return {
          node: <ScoreMeter value={value} />,
          text: String(value),
        };
      }),
      best: {
        ids: bestIds(
          picks.map((c) => ({ id: c.id, value: c.scores[cat.key] })),
          "high",
        ),
        label: "Highest",
      },
    })),
  ];

  const sections: Section[] = [
    { key: "overview", title: "At a glance", rows: overview },
    { key: "cost", title: "Cost", rows: [priceRow, pricingNotes] },
    ...(kind === "venue" ? [{ key: "capacity", title: "Capacity", rows: capacity }] : []),
    { key: "fit", title: "Fit", rows: [fitRow] },
    ...(kind === "venue" ? [{ key: "scores", title: "Your scorecard", rows: scoreRows }] : []),
    { key: "contact", title: "Contact", rows: contactRows },
    { key: "research", title: "Research", rows: researchRows },
  ];
  const sameRow = (row: Row) => allSame(row.cells.map((cell) => cell.text));
  const sameCount = sections.reduce((n, s) => n + s.rows.filter(sameRow).length, 0);
  const vendorJobs = new Set(picks.map((c) => c.category));
  const hasBest = sections.some((s) => s.rows.some((r) => (r.best?.ids.size ?? 0) > 0));

  const photo = (c: CandidateRecord) =>
    photoPreviews && c.photoId ? `${base}/discover/${c.id}/photo/${c.photoId}` : undefined;
  const meta = (c: CandidateRecord) =>
    [
      kind === "venue" ? c.venueCategory : categoryLabel(c.category),
      c.location ? displayLocation(c.location) : null,
    ]
      .filter(Boolean)
      .join(" · ");

  /** A column's heading: photo, name, place and a way to drop it. */
  const columnHead = (c: CandidateRecord, compact: boolean) => (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="relative">
        <CollectionPhoto
          src={photo(c)}
          className={cn("rounded-control", compact ? "h-20" : photo(c) ? "aspect-[3/2]" : "h-20")}
        />
        <Link
          href={removeHref(c.id)}
          scroll={false}
          aria-label={`Remove ${c.name} from comparison`}
          className="absolute top-1.5 right-1.5 inline-flex size-11 items-center justify-center rounded-full bg-surface/90 text-ink-muted shadow-ambient-sm hover:text-ink"
        >
          <X aria-hidden="true" className="size-4" />
        </Link>
      </div>
      <div className="min-w-0">
        <Link
          href={`${base}/discover/${c.id}`}
          className="font-serif text-headline-sm leading-tight wrap-anywhere text-ink decoration-action-emphasis underline-offset-4 hover:underline"
        >
          {c.name}
        </Link>
        {meta(c) && <p className="mt-0.5 text-body-sm wrap-anywhere text-ink-muted">{meta(c)}</p>}
      </div>
    </div>
  );

  const valueCell = (row: Row, c: CandidateRecord, i: number) => {
    const best = row.best?.ids.has(c.id) ?? false;
    return (
      <div className={cn("min-w-0 text-body-md wrap-anywhere", best && "font-semibold")}>
        {row.cells[i]!.node}
        {best && (
          <span className="mt-1 flex">
            <Badge tone="confirmed" className="gap-1 px-2 py-0.5 normal-case">
              <Award aria-hidden="true" className="size-3.5" />
              {row.best!.label}
            </Badge>
          </span>
        )}
      </div>
    );
  };

  const cols = picks.length;

  return (
    <div className="space-y-6">
      {heading}

      {kind === "vendor" && vendorJobs.size > 1 && (
        <p className="flex items-start gap-2 rounded-card bg-status-info-bg p-3 text-body-sm text-status-info-fg">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          These vendors do different jobs ({[...vendorJobs].map(categoryLabel).join(", ")}), so
          their prices cover different things.
        </p>
      )}

      <DifferencesScope
        sameCount={sameCount}
        toolbar={
          hasBest && (
            <p className="flex items-center gap-1.5 text-body-sm text-ink-muted">
              <Award aria-hidden="true" className="size-4 text-action-secondary" />
              Marks the best known value where the numbers are comparable.
            </p>
          )
        }
      >
        {/* Tablet and up: a real table with the names pinned while scrolling. */}
        <table
          className="hidden w-full table-fixed border-separate border-spacing-0 md:table"
          data-testid="side-by-side-table"
        >
          <caption className="sr-only">
            {kind === "venue" ? "Venues" : "Vendors"} side by side
          </caption>
          <colgroup>
            <col className="w-40 lg:w-48" />
            {picks.map((c) => (
              <col key={c.id} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <td className="sticky top-16 z-10 border-b border-border-hairline bg-canvas pb-3 align-bottom">
                <span className="text-body-sm text-ink-muted">
                  {cols} {noun}s
                </span>
              </td>
              {picks.map((c) => (
                <th
                  key={c.id}
                  scope="col"
                  className="sticky top-16 z-10 border-b border-border-hairline bg-canvas px-3 pb-3 text-left align-top font-normal"
                >
                  {columnHead(c, false)}
                </th>
              ))}
            </tr>
          </thead>
          {sections.map((section) => {
            const allSameSection = section.rows.every(sameRow);
            return (
              <tbody
                key={section.key}
                className={cn(allSameSection && "group-data-[differences=only]/differences:hidden")}
              >
                <tr>
                  <th
                    scope="colgroup"
                    colSpan={cols + 1}
                    className="pt-6 pb-2 text-left font-serif text-headline-sm font-normal text-ink"
                  >
                    {section.title}
                  </th>
                </tr>
                {section.rows.map((row) => (
                  <tr
                    key={row.key}
                    data-same={sameRow(row) || undefined}
                    className={cn(
                      "group/row",
                      sameRow(row) && "group-data-[differences=only]/differences:hidden",
                    )}
                  >
                    <th
                      scope="row"
                      className="border-t border-border-hairline bg-surface py-3 pr-3 pl-4 text-left align-top text-body-sm font-semibold text-ink first:rounded-none"
                    >
                      {row.label}
                      {row.hint && (
                        <span className="mt-0.5 block font-normal text-ink-muted">{row.hint}</span>
                      )}
                    </th>
                    {picks.map((c, i) => (
                      <td
                        key={c.id}
                        className={cn(
                          "border-t border-l border-border-hairline bg-surface px-3 py-3 align-top",
                          row.best?.ids.has(c.id) && "bg-status-confirmed-bg/40",
                        )}
                      >
                        {valueCell(row, c, i)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            );
          })}
        </table>

        {/* Phones: one attribute at a time, every value named, columns kept in line. */}
        <div className="md:hidden" data-testid="side-by-side-stack">
          {cols > 2 && (
            <p className="mb-2 flex items-center gap-1.5 text-body-sm text-ink-muted">
              <MoveHorizontal aria-hidden="true" className="size-4 shrink-0" />
              Swipe sideways to see all {cols}.
            </p>
          )}
          <div
            className={cn(cols > 2 && "-mx-margin-mobile overflow-x-auto px-margin-mobile pb-2")}
            role={cols > 2 ? "region" : undefined}
            aria-label={cols > 2 ? "Comparison, scrolls sideways" : undefined}
            tabIndex={cols > 2 ? 0 : undefined}
          >
            <div
              className="grid gap-x-3"
              style={{
                gridTemplateColumns: `repeat(${cols}, minmax(${cols > 2 ? "8.5rem" : "0"}, 1fr))`,
              }}
            >
              {picks.map((c) => (
                <div key={c.id} className="pb-2">
                  {columnHead(c, true)}
                </div>
              ))}
              {sections.map((section) => {
                const allSameSection = section.rows.every(sameRow);
                return (
                  <section
                    key={section.key}
                    aria-label={section.title}
                    className={cn(
                      "col-span-full grid grid-cols-subgrid",
                      allSameSection && "group-data-[differences=only]/differences:hidden",
                    )}
                  >
                    <h2 className="sticky left-0 col-span-full pt-5 pb-1 font-serif text-headline-sm">
                      {section.title}
                    </h2>
                    {section.rows.map((row) => (
                      <div
                        key={row.key}
                        data-same={sameRow(row) || undefined}
                        className={cn(
                          "col-span-full grid grid-cols-subgrid border-t border-border-hairline py-3",
                          sameRow(row) && "group-data-[differences=only]/differences:hidden",
                        )}
                      >
                        <h3 className="sticky left-0 col-span-full mb-1.5 text-label-lg font-semibold text-ink">
                          {row.label}
                          {row.hint && (
                            <span className="block text-body-sm font-normal text-ink-muted">
                              {row.hint}
                            </span>
                          )}
                        </h3>
                        {picks.map((c, i) => (
                          <div
                            key={c.id}
                            className={cn(
                              "min-w-0 rounded-control bg-surface p-2",
                              row.best?.ids.has(c.id) && "bg-status-confirmed-bg/40",
                            )}
                          >
                            <p className="truncate text-label-sm text-ink-muted">{c.name}</p>
                            {valueCell(row, c, i)}
                          </div>
                        ))}
                      </div>
                    ))}
                  </section>
                );
              })}
            </div>
          </div>
        </div>
      </DifferencesScope>

      <p className="text-body-sm text-ink-muted">
        Everything here is what you saved, so open a {noun} to update it. Prices in other currencies
        aren&apos;t converted, and a per-guest price is never marked against a whole-event price. To
        weigh actual quotes for the same guest count, use{" "}
        <Link href={`${base}/discover/compare`} className={link}>
          Compare quotes
        </Link>
        .
      </p>
    </div>
  );
}

/** Five dots and the word, so the rating never relies on the dots alone. */
function ScoreMeter({ value }: { value: number }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span aria-hidden="true" className="inline-flex gap-0.5">
        {[1, 2, 3, 4, 5].map((n) => (
          <span
            key={n}
            className={cn(
              "size-2.5 rounded-full",
              n <= value
                ? "bg-action-secondary"
                : "bg-surface-sunken ring-1 ring-border-control ring-inset",
            )}
          />
        ))}
      </span>
      <span className="tabular-nums">
        {value} · {SCORE_LABELS[value]}
      </span>
    </span>
  );
}
