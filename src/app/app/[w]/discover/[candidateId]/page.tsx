import { ArrowUpRight, Compass, MapPin } from "lucide-react";
import { BreadcrumbTrail } from "@/components/shell/breadcrumb-trail";
import type { Metadata } from "next";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { RichNoteContent } from "@/components/ui/rich-note-content";
import { CollectionPhoto } from "@/components/ui/collection-photo";
import { categoryOptions } from "@/domain/collections/categories";
import { createAdminClient, unscannedDownloadsAllowed } from "@/server/supabase/admin";
import { Card } from "@/components/ui/card";
import { resolveTab, SectionTabs, type SectionTab } from "@/components/ui/section-tabs";
import { TrayButton } from "@/components/ui/tray";
import { ProposalForm } from "@/features/quotes/proposal-form";
import { createProposal } from "@/server/proposals/actions";
import { stageLabel, stageTone } from "@/domain/proposals/stages";
import { QuoteDetail } from "@/features/quotes/quote-detail";
import { QuoteList } from "@/features/quotes/quote-list";
import { StageSelect } from "@/features/quotes/quote-actions";
import { loadLedger } from "@/server/ledger/queries";
import { loadProposalsForCandidate } from "@/server/proposals/queries";
import { categoryLabel } from "@/domain/candidates/categories";
import { shortDate } from "@/features/plan/format";
import { minorToMajorInput } from "@/domain/wedding/settings";
import { DiscoveryFiles } from "@/features/discover/discovery-files";
import { CandidateForm } from "@/features/discover/candidate-form";
import { ArchiveSpaceForm, SpaceForm } from "@/features/discover/space-forms";
import { priceLabel } from "@/features/discover/format";
import { CommentsSection } from "@/features/comments/comments-section";
import { RelatedTasks, relatedTasksLabel } from "@/features/plan/related-tasks";
import { loadTasks } from "@/server/plan/queries";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { archiveCandidate, updateCandidate } from "@/server/candidates/actions";
import {
  loadCandidate,
  loadVenueCategories,
  loadVenueScoreboard,
} from "@/server/candidates/queries";
import { availabilityLabel, displayHost } from "@/domain/candidates/input";
import { addressSourceText, formatAddressLine, reviewReasonText } from "@/domain/places/address";
import { placeFormDefaults, savedPlaceInfo } from "@/features/discover/place-defaults";
import { loadRegions } from "@/server/places/regions";
import {
  formatTenths,
  rankVenues,
  SCORE_CATEGORIES,
  SCORE_LABELS,
  weightedScore,
} from "@/domain/venues/scorecard";
import { VenueScoresForm } from "@/features/venues/scorecard-forms";
import type { BadgeTone } from "@/components/ui/badge";
import { loadEventLocations, loadSpacesForVenue } from "@/server/events/location";
import { loadEventVendorData } from "@/server/events/vendors";
import { WorksAt } from "@/features/events/works-at";
import { loadEventLabels } from "@/server/timeline/queries";
import { loadWeddingSettings } from "@/server/workspace/queries";

export const metadata: Metadata = { title: "Venue or vendor" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const link =
  "inline-flex min-h-11 items-center font-semibold wrap-anywhere text-action-emphasis underline underline-offset-4";

export default async function CandidatePage({
  params,
  searchParams,
}: {
  params: Promise<{ w: string; candidateId: string }>;
  searchParams: Promise<{ tab?: string | string[]; quote?: string | string[] }>;
}) {
  const { w, candidateId } = await params;
  const { tab: tabParam, quote: quoteParam } = await searchParams;
  const access = await requireWorkspace(w);
  if (!UUID.test(candidateId)) notFound();
  const base = `/app/${access.wedding.id}`;
  const canManageFiles = hasCapability(access, "budget.manage");
  const canManage = hasCapability(access, "vendors.manage");
  const about = { kind: "candidate", id: candidateId.toLowerCase() } as const;
  const [
    c,
    settings,
    quotes,
    ledger,
    spaces,
    locations,
    eventLabels,
    eventVendors,
    todos,
    regions,
  ] = await Promise.all([
    loadCandidate(access.wedding.id, candidateId),
    loadWeddingSettings(access.wedding.id),
    loadProposalsForCandidate(access.wedding.id, candidateId),
    loadLedger(access.wedding.id),
    loadSpacesForVenue(access.wedding.id, candidateId),
    loadEventLocations(access.wedding.id),
    loadEventLabels(access.wedding.id),
    loadEventVendorData(access.wedding.id),
    loadTasks(access.wedding.id, about),
    loadRegions(access.wedding.id),
  ]);
  if (!c) notFound();
  const weights = settings.venueScoreWeights;
  const score = weightedScore(c.scores, weights);
  const rank =
    c.kind === "venue" && score.complete
      ? (rankVenues(await loadVenueScoreboard(access.wedding.id), weights).get(c.id) ?? null)
      : null;
  const place = c.place;
  const region = regions.find((r) => r.id === place.regionId) ?? null;
  const canEditWeights = hasCapability(access, "settings.edit");
  const venueCategories =
    c.kind === "venue" && canManage
      ? categoryOptions(await loadVenueCategories(access.wedding.id)).map(({ label }) => label)
      : [];
  const photo =
    c.photoId && unscannedDownloadsAllowed()
      ? `${base}/discover/${c.id}/photo/${c.photoId}`
      : undefined;
  const heldHere = eventLabels.filter((e) => locations.get(e.id)?.venue.id === candidateId);
  const currency = c.priceCurrency ?? settings.baseCurrency;
  const booking = ledger.commitments.find(
    (x) => x.candidateId === candidateId && x.status === "active",
  );
  const canBook =
    hasCapability(access, "budget.manage") &&
    canManage &&
    !booking &&
    c.stage !== "booked" &&
    c.stage !== "declined" &&
    c.stage !== "cancelled";
  const price = priceLabel(c.priceMinor, c.priceBasis, c.priceCurrency);
  /** Their own site; the page details were read from stands in when none is saved. */
  const website = c.contactWebsite ?? c.sourceUrl;

  const venue = c.kind === "venue";
  const category = c.venueCategory ?? categoryLabel(c.category);
  const canChangeStage = canManage && c.stage !== "booked" && c.stage !== "cancelled";
  const hasPlanningActions = canChangeStage || booking || canBook;
  const tabs: SectionTab[] = [
    { id: "details", label: "Details" },
    ...(venue ? [{ id: "scorecard", label: "Scorecard" }] : []),
    { id: "quotes", label: "Quotes" },
    ...(canManageFiles ? [{ id: "files", label: "Files" }] : []),
    venue ? { id: "spaces", label: "Spaces" } : { id: "events", label: "Events" },
    { id: "todos", label: relatedTasksLabel(todos) },
    { id: "comments", label: "Comments" },
  ];
  const tab = resolveTab(tabParam, tabs);
  // The Quotes tab lists quotes beside the open one. A quote named in the URL opens on its own on a
  // phone; without one, the first quote shows beside the list on wider screens only.
  const wantedQuote = Array.isArray(quoteParam) ? quoteParam[0] : quoteParam;
  const chosenQuote = quotes.find((q) => q.id === wantedQuote) ?? null;
  const openQuote = chosenQuote ?? quotes[0] ?? null;
  const quotesHref = `${base}/discover/${c.id}?tab=quotes`;

  return (
    <div className="max-w-5xl space-y-5 md:space-y-6">
      <BreadcrumbTrail
        basePath={base}
        crumbs={[
          { path: "", label: "Home" },
          { path: "vendors", label: "Vendors" },
          { path: `discover/${c.kind}s`, label: venue ? "Venues" : "Vendor list" },
          { path: `discover/${c.id}`, label: c.name },
        ]}
      />
      <Card
        className={
          photo
            ? "grid items-center gap-5 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] md:gap-8"
            : ""
        }
      >
        <header className="min-w-0 space-y-4">
          <div className="space-y-2">
            <p className="text-label-lg font-semibold wrap-anywhere text-ink-muted">{category}</p>
            <h1 className="font-serif text-headline-mobile wrap-anywhere md:text-headline-lg">
              {c.name}
            </h1>
            {c.location && (
              <p className="flex items-start gap-2 text-body-md wrap-anywhere text-ink-muted">
                <MapPin aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                <span className="min-w-0">
                  <span className="sr-only">Location: </span>
                  {c.location}
                </span>
              </p>
            )}
            {region && (
              <p className="flex items-start gap-2 text-body-md wrap-anywhere text-ink-muted">
                <Compass aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                <span className="min-w-0">
                  <span className="sr-only">Region: </span>
                  {region.name}
                </span>
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge tone={stageTone(c.stage)}>{stageLabel(c.stage)}</Badge>
            {c.isFavorite && <Badge tone="confirmed">Favorite</Badge>}
            {place.reviewReason && <Badge tone="pending">Check location</Badge>}
            {venue && c.availability && (
              <Badge tone={AVAILABILITY_TONE[c.availability]}>
                {availabilityLabel(c.availability)}
              </Badge>
            )}
          </div>
          {venue && (
            <dl className="grid grid-cols-3 gap-2 rounded-card border border-border-hairline bg-surface-muted p-3 text-center">
              <Fact label="Score">
                {score.tenths === null ? (
                  "–"
                ) : (
                  <>
                    {formatTenths(score.tenths)}
                    <span className="text-body-sm font-normal text-ink-muted"> / 5</span>
                  </>
                )}
              </Fact>
              <Fact label="Rank">
                {rank ? (
                  <>
                    #{rank.rank}
                    <span className="text-body-sm font-normal text-ink-muted"> of {rank.of}</span>
                  </>
                ) : (
                  "–"
                )}
              </Fact>
              <Fact label="Max guests">{c.maxGuests ?? "–"}</Fact>
            </dl>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {canManage && (
              <TrayButton
                label={venue ? "Edit venue" : "Edit vendor"}
                variant="primary"
                size="sm"
                title={`Edit ${c.name}`}
              >
                {c.priceCurrency !== null && c.priceCurrency !== settings.baseCurrency && (
                  <p className="text-body-md text-ink-muted">
                    This price was entered in {c.priceCurrency}, but your wedding now uses{" "}
                    {settings.baseCurrency}. Saving a new amount records it in{" "}
                    {settings.baseCurrency}.
                  </p>
                )}
                <CandidateForm
                  action={updateCandidate}
                  kind={c.kind}
                  currency={c.priceMinor !== null ? currency : settings.baseCurrency}
                  submitLabel="Save changes"
                  pendingLabel="Saving…"
                  defaults={{
                    name: c.name,
                    category: c.category === "venue" ? "" : c.category,
                    venueCategory: c.venueCategory ?? "",
                    sourceUrl: c.sourceUrl ?? "",
                    sourceCheckedOn: c.sourceCheckedOn ?? "",
                    place: placeFormDefaults(place),
                    pricingDisplay: c.pricingDisplay ?? "",
                    price: minorToMajorInput(c.priceMinor, currency),
                    priceBasis: c.priceBasis ?? "",
                    notes: c.notes ?? "",
                    seatedCapacity: c.seatedCapacity?.toString() ?? "",
                    ceremonyCapacity: c.ceremonyCapacity?.toString() ?? "",
                    generalEmail: c.generalEmail ?? "",
                    contactName: c.contactName ?? "",
                    contactEmail: c.contactEmail ?? "",
                    contactWebsite: c.contactWebsite ?? "",
                    maxGuests: c.maxGuests?.toString() ?? "",
                    availability: c.availability ?? "",
                    availabilityNote: c.availabilityNote ?? "",
                  }}
                  regions={regions}
                  savedPlace={savedPlaceInfo(place)}
                  lookupWorkspaceId={access.wedding.id}
                  savedPhoto={c.photoId ? { url: photo ?? null } : null}
                  venueCategories={venueCategories}
                  remove={{ action: archiveCandidate }}
                  hidden={{
                    workspaceId: access.wedding.id,
                    candidateId: c.id,
                    version: String(c.version),
                  }}
                />
              </TrayButton>
            )}
            {website && (
              <a
                href={website}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className={buttonClasses({ variant: "quiet", size: "sm" })}
              >
                Visit website <ArrowUpRight aria-hidden="true" className="size-4" />
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            )}
          </div>
          {c.photoId && !photo && (
            <p className="text-body-sm text-ink-muted">
              Photo saved. Previews are turned off on this server.
            </p>
          )}
        </header>
        {photo && <CollectionPhoto src={photo} className="aspect-video rounded-control" />}
      </Card>

      <SectionTabs
        label="Record sections"
        basePath={`${base}/discover/${c.id}`}
        tabs={tabs}
        active={tab}
      />

      {tab === "details" && (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-5">
            <Card as="section" aria-labelledby="details-heading" className="min-w-0 space-y-5">
              <h2 id="details-heading" className="scroll-mt-20 font-serif text-headline-sm">
                Details
              </h2>
              <dl className="grid gap-4 text-body-md sm:grid-cols-2">
                {venue && (
                  <Item label="Max guests">
                    {c.maxGuests ?? "Not entered yet"}
                    {(c.seatedCapacity !== null || c.ceremonyCapacity !== null) && (
                      <span className="block text-body-sm">
                        {[
                          c.seatedCapacity !== null ? `Seats ${c.seatedCapacity}` : null,
                          c.ceremonyCapacity !== null ? `Ceremony ${c.ceremonyCapacity}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    )}
                  </Item>
                )}
                {venue && (
                  <Item label="Availability">
                    {availabilityLabel(c.availability)}
                    {c.availabilityNote && (
                      <span className="block text-body-sm">{c.availabilityNote}</span>
                    )}
                  </Item>
                )}
                <Item label="Location">
                  <span data-testid="place-address">
                    {formatAddressLine(place.fields) ?? c.location ?? "Not entered yet"}
                  </span>
                  {place.admin2 && <span className="block text-body-sm">{place.admin2}</span>}
                  {place.source && (
                    <span className="block text-body-sm">{addressSourceText(place.source)}</span>
                  )}
                  {place.original &&
                    place.original !== (formatAddressLine(place.fields) ?? c.location) && (
                      <span className="block text-body-sm">
                        As written{place.sourceUrl ? ` on ${displayHost(place.sourceUrl)}` : ""}: “
                        {place.original}”
                      </span>
                    )}
                  {place.placeId?.startsWith("geonames:") && (
                    <span className="block text-body-sm">Place data © GeoNames (CC BY 4.0)</span>
                  )}
                  {place.reviewReason && (
                    <span className="block text-body-sm font-semibold" data-testid="place-review">
                      {reviewReasonText(place.reviewReason)}
                    </span>
                  )}
                </Item>
                <Item label="Region">
                  <span data-testid="place-region">{region ? region.name : "None"}</span>
                </Item>
                <Item label="Price">
                  {price ?? "Not entered yet"}
                  {c.pricingDisplay && (
                    <RichNoteContent value={c.pricingDisplay} className="mt-1" />
                  )}
                </Item>
                <Item label="Source page">
                  {c.sourceUrl ? (
                    <a
                      href={c.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="font-semibold text-action-emphasis underline underline-offset-4"
                    >
                      {displayHost(c.sourceUrl)}
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  ) : (
                    "Not entered yet"
                  )}
                  {c.sourceUrl && (
                    <span className="block text-body-sm">
                      Last checked{" "}
                      {c.sourceCheckedOn ? shortDate(c.sourceCheckedOn) : "not recorded"}
                    </span>
                  )}
                </Item>
              </dl>
              {c.notes && (
                <div className="space-y-2 border-t border-border-hairline pt-4">
                  <h3 className="text-label-lg font-semibold">Notes</h3>
                  <div className="text-body-md wrap-anywhere text-ink-muted">
                    <RichNoteContent value={c.notes} />
                  </div>
                </div>
              )}
            </Card>
          </div>
          <div className="min-w-0 space-y-5">
            <Card as="section" aria-labelledby="contact-heading" className="min-w-0 space-y-4">
              <h2 id="contact-heading" className="font-serif text-headline-sm">
                Contact
              </h2>
              <dl className="grid gap-4 text-body-md">
                <Item label="Website">
                  {c.contactWebsite ? (
                    <a
                      href={c.contactWebsite}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="font-semibold wrap-anywhere text-action-emphasis underline underline-offset-4"
                    >
                      {displayHost(c.contactWebsite)}
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  ) : (
                    "Not entered yet"
                  )}
                </Item>
                <Item label="General email">
                  {c.generalEmail ? <EmailLink email={c.generalEmail} /> : "Not entered yet"}
                </Item>
                <Item label="Contact name">{c.contactName ?? "Not entered yet"}</Item>
                <Item label="Contact email">
                  {c.contactEmail ? <EmailLink email={c.contactEmail} /> : "Not entered yet"}
                </Item>
              </dl>
            </Card>
            {hasPlanningActions && (
              <Card as="section" aria-labelledby="stage-heading" className="min-w-0 space-y-3">
                <h2 id="stage-heading" className="font-serif text-headline-sm">
                  Planning
                </h2>
                <div className="flex flex-col items-start gap-1">
                  {canChangeStage && (
                    <StageSelect
                      workspaceId={access.wedding.id}
                      candidateId={c.id}
                      version={c.version}
                      stage={c.stage}
                    />
                  )}
                  {booking ? (
                    <Link href={`${base}/plan/budget/bookings/${booking.id}`} className={link}>
                      See the booking and payments
                    </Link>
                  ) : canBook ? (
                    <Link href={`${base}/discover/${c.id}/book`} className={link}>
                      Record a booking
                    </Link>
                  ) : null}
                </div>
              </Card>
            )}
          </div>
        </div>
      )}

      {tab === "scorecard" && venue && (
        <Card
          as="section"
          aria-labelledby="scorecard-heading"
          className="min-w-0 space-y-4"
          data-testid="scorecard"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="scorecard-heading" className="scroll-mt-20 font-serif text-headline-sm">
              Scorecard
            </h2>
            {canManage && (
              <TrayButton
                label={score.rated === 0 ? "Rate this venue" : "Edit ratings"}
                title={`Rate ${c.name}`}
                variant="outline"
                size="sm"
                description="Your own impressions, from 1 to 5. The weights come from your planning preferences."
              >
                <VenueScoresForm
                  workspaceId={access.wedding.id}
                  candidateId={c.id}
                  version={c.version}
                  scores={c.scores}
                  weights={weights}
                />
              </TrayButton>
            )}
          </div>
          <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
            <p className="font-serif text-headline-md leading-none">
              {score.tenths === null ? "Not scored" : formatTenths(score.tenths)}
              {score.tenths !== null && (
                <span className="font-sans text-body-md text-ink-muted"> out of 5</span>
              )}
            </p>
            <p className="text-body-md text-ink-muted">
              {rank
                ? `Ranked ${rank.rank} of ${rank.of} fully rated ${rank.of === 1 ? "venue" : "venues"}`
                : score.rated === 0
                  ? "Rate each category to see a weighted score and rank."
                  : `Provisional: ${score.rated} of ${score.counted} categories rated. Rate the rest to rank it.`}
            </p>
          </div>
          <ul className="divide-y divide-border-hairline">
            {SCORE_CATEGORIES.map((cat) => {
              const value = c.scores[cat.key];
              return (
                <li
                  key={cat.key}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 py-3"
                >
                  <span className="min-w-0">
                    <span className="block font-semibold">{cat.label}</span>
                    <span className="block text-body-sm text-ink-muted">
                      Counts {weights[cat.key]}% · {cat.consider}
                    </span>
                  </span>
                  <span
                    className={
                      value === null
                        ? "text-right text-body-md text-ink-muted"
                        : "text-right text-body-md font-semibold whitespace-nowrap"
                    }
                  >
                    {value === null ? "Not rated" : `${value} · ${SCORE_LABELS[value]}`}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="text-body-sm text-ink-muted">
            Weighted score = each rating × its weight, averaged over the rated categories.
            {canEditWeights && (
              <>
                {" "}
                <Link
                  href={`${base}/vendors?weights=1`}
                  className="font-semibold text-action-emphasis underline underline-offset-4"
                >
                  Change the weights
                </Link>
              </>
            )}
          </p>
        </Card>
      )}

      {tab === "quotes" && (
        <section aria-labelledby="quotes-heading" className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <h2 id="quotes-heading" className="scroll-mt-20 font-serif text-headline-sm">
                Quotes
              </h2>
              <p className="text-body-md text-ink-muted">
                {quotes.length === 0
                  ? `Record what ${c.name} quoted you, cost by cost.`
                  : `${quotes.length} ${quotes.length === 1 ? "quote" : "quotes"} from ${c.name}. Totals show only what's known.`}
              </p>
            </div>
            {canManage && (
              <TrayButton
                label="Add a quote"
                variant={quotes.length === 0 ? "primary" : "outline"}
                size="sm"
                title={`Add a quote from ${c.name}`}
                openOnParam="addQuote"
                description="Start with the basics, then add each cost. This only records what you were told. It doesn't book anything."
              >
                <ProposalForm
                  action={createProposal}
                  acceptFiles={canManageFiles && createAdminClient() !== null}
                  submitLabel="Save and add costs"
                  pendingLabel="Saving…"
                  defaults={{ title: "", receivedOn: "", validUntil: "", sourceUrl: "", notes: "" }}
                  hidden={{
                    workspaceId: access.wedding.id,
                    candidateId: c.id,
                    idempotencyKey: randomUUID(),
                  }}
                />
              </TrayButton>
            )}
          </div>
          {quotes.length === 0 || !openQuote ? (
            <Card className="space-y-2 text-center">
              <p className="font-serif text-headline-sm">No quotes added yet.</p>
              <p className="mx-auto max-w-prose text-body-md text-ink-muted">
                When {c.name} sends prices, add them here line by line. Anything you don&apos;t know
                yet stays marked as unknown, never zero, so you can compare honestly later.
              </p>
            </Card>
          ) : (
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)] lg:gap-6">
              <div className={chosenQuote ? "hidden min-w-0 lg:block" : "min-w-0"}>
                <QuoteList
                  label={`Quotes from ${c.name}`}
                  quotes={quotes}
                  base={base}
                  candidateId={c.id}
                  guestCount={settings.targetGuestCount}
                  selectedId={openQuote.id}
                />
              </div>
              <div className={chosenQuote ? "min-w-0" : "hidden min-w-0 lg:block"}>
                <QuoteDetail
                  key={openQuote.id}
                  workspaceId={access.wedding.id}
                  candidateId={c.id}
                  quote={openQuote}
                  guestCount={settings.targetGuestCount}
                  canManage={canManage}
                  canManageFiles={canManageFiles}
                  bookHref={
                    canBook && openQuote.status === "open"
                      ? `${base}/discover/${c.id}/book?proposal=${openQuote.id}`
                      : null
                  }
                  listHref={quotesHref}
                />
              </div>
            </div>
          )}
        </section>
      )}

      {tab === "files" && canManageFiles && (
        <Card>
          <DiscoveryFiles
            workspaceId={access.wedding.id}
            target={{ kind: "candidate", id: c.id }}
            quotes={quotes}
          />
        </Card>
      )}
      {tab === "spaces" && venue && (
        <Card
          as="section"
          aria-labelledby="spaces-heading"
          className="min-w-0 space-y-3"
          data-testid="spaces"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="spaces-heading" className="scroll-mt-20 font-serif text-headline-sm">
              Spaces
            </h2>
            {canManage && (
              <TrayButton
                label="Add a space"
                variant="outline"
                size="sm"
                title={`Add a space at ${c.name}`}
                description="A room or area an event could use. Capacities are only what you were told."
              >
                <SpaceForm workspaceId={access.wedding.id} venueId={c.id} />
              </TrayButton>
            )}
          </div>
          {spaces.length === 0 ? (
            <p className="text-body-md text-ink-muted">No spaces added yet.</p>
          ) : (
            <ul className="space-y-3">
              {spaces.map((sp) => (
                <li
                  key={sp.id}
                  className="flex flex-wrap items-start justify-between gap-3 rounded-card border border-border-hairline p-4"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="font-semibold break-words">{sp.name}</p>
                    <p className="text-body-md text-ink-muted">
                      {[
                        sp.seatedCapacity !== null ? `Seats ${sp.seatedCapacity}` : null,
                        sp.standingCapacity !== null ? `Standing ${sp.standingCapacity}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "Capacity not entered yet"}
                    </p>
                    {sp.notes && (
                      <div className="text-body-md text-ink-muted">
                        <RichNoteContent value={sp.notes} />
                      </div>
                    )}
                  </div>
                  {canManage && (
                    <TrayButton
                      label="Edit"
                      ariaLabel={`Edit ${sp.name}`}
                      variant="outline"
                      size="sm"
                      title={`Edit ${sp.name}`}
                    >
                      <SpaceForm
                        workspaceId={access.wedding.id}
                        venueId={c.id}
                        space={{ id: sp.id, version: sp.version }}
                        defaults={{
                          name: sp.name,
                          seatedCapacity: sp.seatedCapacity?.toString() ?? "",
                          standingCapacity: sp.standingCapacity?.toString() ?? "",
                          notes: sp.notes ?? "",
                        }}
                      />
                      <div className="border-t border-border-hairline pt-4">
                        <ArchiveSpaceForm
                          workspaceId={access.wedding.id}
                          spaceId={sp.id}
                          version={sp.version}
                        />
                      </div>
                    </TrayButton>
                  )}
                </li>
              ))}
            </ul>
          )}
          {heldHere.length > 0 && (
            <p className="text-body-md text-ink-muted" data-testid="held-here">
              Events here:{" "}
              {heldHere.map((e, i) => (
                <span key={e.id}>
                  {i > 0 && ", "}
                  <Link href={`${base}/plan/events/${e.id}`} className={link}>
                    {e.name}
                  </Link>
                </span>
              ))}
            </p>
          )}
        </Card>
      )}

      {tab === "events" && !venue && (
        <Card id="events" className="scroll-mt-20">
          <WorksAt
            workspaceId={access.wedding.id}
            vendorId={c.id}
            vendorName={c.name}
            events={eventLabels}
            linkedEventIds={eventVendors.byVendor.get(c.id) ?? []}
            canManage={canManage}
            headingId="works-at-heading"
          />
        </Card>
      )}

      {tab === "todos" && (
        <Card id="todos" className="scroll-mt-20">
          <RelatedTasks
            access={access}
            about={about}
            name={c.name}
            group={venue ? "Venues" : "Vendors"}
            tasks={todos}
          />
        </Card>
      )}

      {tab === "comments" && (
        <Card id="comments" className="scroll-mt-20">
          <CommentsSection
            workspaceId={access.wedding.id}
            role={access.membership.role}
            kind="candidate"
            subjectId={c.id}
          />
        </Card>
      )}
    </div>
  );
}

const AVAILABILITY_TONE: Record<"available" | "limited" | "unavailable", BadgeTone> = {
  available: "confirmed",
  limited: "pending",
  unavailable: "neutral",
};

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col-reverse gap-0.5">
      <dt className="text-label-md font-semibold text-ink-muted uppercase">{label}</dt>
      <dd className="font-serif text-headline-sm leading-tight wrap-anywhere">{children}</dd>
    </div>
  );
}

function EmailLink({ email }: { email: string }) {
  return (
    <a
      href={`mailto:${email}`}
      className="font-semibold wrap-anywhere text-action-emphasis underline underline-offset-4"
    >
      {email}
    </a>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-label-lg font-semibold">{label}</dt>
      <dd className="wrap-anywhere text-ink-muted">{children}</dd>
    </div>
  );
}
