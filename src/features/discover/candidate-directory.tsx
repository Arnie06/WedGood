import { randomUUID } from "node:crypto";
import Link from "next/link";
import type { ReactNode } from "react";
import { WorkspacePageHeading } from "@/components/shell/workspace-page-heading";
import { Card, CardTitle } from "@/components/ui/card";
import { buttonClasses } from "@/components/ui/button";
import { TrayButton } from "@/components/ui/tray";
import { SearchSelect } from "@/components/ui/search-select";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { ViewToggle } from "@/components/ui/view-toggle";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { nextSort, parseSort, sortRows, type SortValue } from "@/domain/display/sort";
import { stageLabel } from "@/domain/proposals/stages";
import { cn } from "@/lib/cn";
import { isListView } from "@/domain/display/view";
import { pageView } from "@/server/display/view";
import { type CandidateKind, VENDOR_CATEGORIES } from "@/domain/candidates/categories";
import { categoryOptions } from "@/domain/collections/categories";
import { unscannedDownloadsAllowed } from "@/server/supabase/admin";
import { filterCandidates, parseFilters } from "@/domain/candidates/filter";
import { MOVABLE_STAGES, PIPELINE_STAGES, isPipelineStage } from "@/domain/proposals/stages";
import { parseMajorToMinor } from "@/domain/wedding/settings";
import { CandidateRow } from "@/features/discover/candidate-row";
import {
  SelectAllCheckbox,
  SelectionBar,
  SelectionProvider,
  type SelectableCandidate,
} from "@/features/discover/candidate-selection";
import { parseSideBySideIds } from "@/domain/candidates/side-by-side";
import { rankVenues, weightedScore } from "@/domain/venues/scorecard";
import { CandidateForm, EMPTY_CANDIDATE_DEFAULTS } from "@/features/discover/candidate-form";
import { createCandidate } from "@/server/candidates/actions";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { loadCandidates } from "@/server/candidates/queries";
import { loadWeddingSettings } from "@/server/workspace/queries";
import {
  browsePath,
  hasPlaceFilter,
  matchesPlace,
  NO_PLACE_FILTERS,
  parsePlaceFilters,
  placeFacets,
  placeParams,
  placeSearchText,
  type PlaceFilters,
} from "@/domain/places/browse";
import { loadRegions } from "@/server/places/regions";

const EMPTY_CANDIDATE = EMPTY_CANDIDATE_DEFAULTS;

const link = "font-semibold text-action-emphasis underline underline-offset-4";
const checkbox = "flex min-h-11 items-center gap-3 text-body-md";

export type DiscoverPageProps = {
  params: Promise<{ w: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function CandidateDirectory({
  params,
  searchParams,
  kind,
}: DiscoverPageProps & { kind?: CandidateKind }) {
  const access = await requireWorkspace((await params).w);
  const base = `/app/${access.wedding.id}`;
  const path = `${base}/discover${kind ? `/${kind}s` : ""}`;
  const title = kind === "venue" ? "Venues" : kind === "vendor" ? "Vendors" : "Venues & vendors";
  const canManage = hasCapability(access, "vendors.manage");
  const [settings, saved, query, regions] = await Promise.all([
    loadWeddingSettings(access.wedding.id),
    loadCandidates(access.wedding.id),
    searchParams,
    loadRegions(access.wedding.id),
  ]);
  // Search and fit checks also see the city, state, country and region (ADR-043).
  const candidates = saved.map((c) => ({ ...c, placeText: placeSearchText(c, regions) }));
  const all = kind ? candidates.filter((candidate) => candidate.kind === kind) : candidates;
  const currency = settings.baseCurrency;
  // Rank across every saved venue, not just the ones a filter shows, so a rank means the same
  // thing on this list as on the venue's own page.
  const weights = settings.venueScoreWeights;
  const ranks = rankVenues(
    candidates.filter((c) => c.kind === "venue").map((c) => ({ id: c.id, scores: c.scores })),
    weights,
  );
  const { filters, errors } = parseFilters(query, currency, parseMajorToMinor);
  if (kind === "venue" || (filters.category === "venue" && kind === "vendor"))
    filters.category = "all";
  if (kind === "vendor") filters.minSeated = null;
  const stageParam = typeof query.stage === "string" ? query.stage : "";
  const stage = isPipelineStage(stageParam) ? stageParam : "all";
  const venueCategories = kind === "venue" ? categoryOptions(all.map((c) => c.venueCategory)) : [];
  const selectedCategory = venueCategories.find(({ key }) => key === query.venueCategory)?.key;
  // `?view=grid` was the old venue grid link; it still opens the grid.
  const layout = await pageView(
    access.wedding.id,
    { layout: query.layout ?? (query.view === "grid" ? "grid" : undefined) },
    "list",
  );
  const layoutParam =
    typeof query.layout === "string" && isListView(query.layout) ? query.layout : null;
  const photoPreviews = unscannedDownloadsAllowed();
  const placeFilters = parsePlaceFilters(query);
  const facets = placeFacets(all, placeFilters, regions);
  const path_ = browsePath(placeFilters, facets);
  const inStage = all.filter(
    (c) =>
      (stage === "all" || c.stage === stage) &&
      (!selectedCategory || c.venueCategory?.toLowerCase() === selectedCategory) &&
      matchesPlace(c, placeFilters),
  );
  const { matches, hiddenUnknown } = filterCandidates(inStage, filters, currency);
  const filtered =
    filters.q !== "" ||
    filters.category !== "all" ||
    filters.minSeated !== null ||
    filters.maxPriceMinor !== null ||
    filters.favoritesOnly ||
    selectedCategory !== undefined ||
    stage !== "all" ||
    hasPlaceFilter(placeFilters);
  const numeric = filters.minSeated !== null || filters.maxPriceMinor !== null;
  const showMore =
    numeric ||
    stage !== "all" ||
    filters.category !== "all" ||
    filters.favoritesOnly ||
    filters.includeUnknown;

  // Keep every active filter when offering to include unknowns.
  const activeQuery = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    const value = Array.isArray(v) ? v[0] : v;
    if (value !== undefined && !["addVenue", "addVendor", "picked"].includes(k))
      activeQuery.set(k, value);
  }
  const withUnknown = new URLSearchParams(activeQuery);
  withUnknown.set("unknown", "1");
  // The old `view` param is replaced by `layout` on every link from here.
  activeQuery.delete("view");
  const viewQuery = Object.fromEntries(activeQuery);
  // Table sorting (`?sort=&dir=`). Prices in another currency can't be compared, so they go last.
  const sortReaders: Record<string, (c: (typeof matches)[number]) => SortValue> = {
    name: (c) => c.name,
    stage: (c) => stageLabel(c.stage),
    price: (c) => (c.priceCurrency && c.priceCurrency !== currency ? null : c.priceMinor),
    ...(kind !== "vendor" && {
      score: (c) => (c.kind === "venue" ? weightedScore(c.scores, weights).tenths : null),
    }),
  };
  const tableSort = parseSort(query, new Set(Object.keys(sortReaders)));
  const tableRows = tableSort
    ? sortRows(matches, sortReaders[tableSort.key]!, tableSort.dir)
    : matches;
  const sortHref = (set: { sort: string | null; dir: string | null }) => {
    const next = new URLSearchParams(activeQuery);
    if (layoutParam) next.set("layout", layoutParam);
    for (const [k, v] of Object.entries(set)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    return next.size ? `${path}?${next}` : path;
  };
  const clearHref = layoutParam ? `${path}?layout=${layoutParam}` : path;
  /** The list with other filters kept and the place filters replaced. */
  const placeHref = (next: PlaceFilters) => {
    const q = new URLSearchParams(activeQuery);
    for (const k of ["country", "state", "region", "city", "review"]) q.delete(k);
    if (layoutParam) q.set("layout", layoutParam);
    for (const [k, v] of Object.entries(placeParams(next))) q.set(k, v);
    return q.size ? `${path}?${q}` : path;
  };
  const anyPlaces =
    facets.countries.length > 0 || facets.regions.length > 0 || facets.needsReview > 0;
  // Side-by-side picks (Venues and Vendors pages only; "All saved" mixes the two kinds).
  // Shown from the first saved one, so the feature is visible before there's a second to pick.
  const comparable = kind !== undefined && all.length >= 1;
  const selectOptions: SelectableCandidate[] = all.map((c) => ({
    id: c.id,
    name: c.name,
    version: c.version,
    stage: c.stage,
    category: c.category,
    venueCategory: c.venueCategory,
    isFavorite: c.isFavorite,
  }));
  const shownIds = matches.map((c) => c.id);
  const picked = parseSideBySideIds(query.picked);

  return (
    <div className="space-y-6">
      <WorkspacePageHeading
        title={title}
        description="Keep your shortlist, quotes and research together."
        actions={
          canManage && (
            <>
              {kind !== "vendor" && (
                <TrayButton
                  label="Add a venue"
                  title="Add a venue"
                  description="Only the name is required. Anything you leave blank stays unknown."
                  openOnParam="addVenue"
                >
                  <CandidateForm
                    action={createCandidate}
                    kind="venue"
                    currency={currency}
                    defaults={EMPTY_CANDIDATE}
                    lookupWorkspaceId={access.wedding.id}
                    venueCategories={venueCategories.map(({ label }) => label)}
                    regions={regions}
                    hidden={{ workspaceId: access.wedding.id, idempotencyKey: randomUUID() }}
                    submitLabel="Save"
                    pendingLabel="Saving…"
                  />
                </TrayButton>
              )}
              {kind !== "venue" && (
                <TrayButton
                  label="Add a vendor"
                  variant={kind ? "primary" : "outline"}
                  title="Add a vendor"
                  description="Only the name and what they do are required."
                  openOnParam="addVendor"
                >
                  <CandidateForm
                    action={createCandidate}
                    kind="vendor"
                    currency={currency}
                    defaults={EMPTY_CANDIDATE}
                    lookupWorkspaceId={access.wedding.id}
                    regions={regions}
                    hidden={{ workspaceId: access.wedding.id, idempotencyKey: randomUUID() }}
                    submitLabel="Save"
                    pendingLabel="Saving…"
                  />
                </TrayButton>
              )}
            </>
          )
        }
      />

      {all.length > 0 && (
        <p className="text-body-sm text-ink-muted">
          Fit checks use saved location, seated capacity and whole-event price where available.{" "}
          <Link href={`${base}/vendors`} className={link}>
            Review planning preferences
          </Link>
        </p>
      )}
      {all.length > 0 && (
        <form
          method="get"
          className="space-y-2"
          role="search"
          aria-label="Filter saved venues and vendors"
        >
          {layoutParam && <input type="hidden" name="layout" value={layoutParam} />}
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-0 max-w-md flex-1 basis-32">
              <TextField
                label="Search"
                name="q"
                type="search"
                autoComplete="off"
                placeholder="Name, place or note"
                defaultValue={filters.q}
              />
            </div>
            {venueCategories.length > 0 && (
              <div className="min-w-0 max-w-48 flex-1 basis-32">
                <SelectField
                  label="Category"
                  name="venueCategory"
                  defaultValue={selectedCategory ?? ""}
                >
                  <option value="">All categories</option>
                  {venueCategories.map(({ key, label }) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </SelectField>
              </div>
            )}
            <div className="flex min-h-12 flex-wrap items-center gap-3">
              <button type="submit" className={buttonClasses({ variant: "secondary", size: "sm" })}>
                Apply filters
              </button>
              {filtered && (
                <a href={clearHref} className={link}>
                  Clear filters
                </a>
              )}
            </div>
          </div>
          {anyPlaces && (
            <fieldset className="space-y-3" data-testid="place-filters">
              <legend className="text-label-lg font-semibold">Where</legend>
              {path_.length > 0 && (
                <nav aria-label="Place you're browsing">
                  <ol className="flex flex-wrap items-center gap-x-2 text-body-md">
                    <li>
                      <a
                        href={placeHref({ ...NO_PLACE_FILTERS, review: placeFilters.review })}
                        className={link}
                      >
                        Everywhere
                      </a>
                    </li>
                    {path_.map((step, i) => (
                      <li key={step.label} className="flex items-center gap-x-2">
                        <span aria-hidden="true">›</span>
                        {i === path_.length - 1 ? (
                          <span aria-current="page">{step.label}</span>
                        ) : (
                          <a href={placeHref(step.filters)} className={link}>
                            {step.label}
                          </a>
                        )}
                      </li>
                    ))}
                  </ol>
                </nav>
              )}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <SearchSelect
                  label="Country"
                  name="country"
                  defaultValue={placeFilters.country ?? ""}
                  options={[
                    { value: "", label: "Any country" },
                    ...facets.countries.map((o) => ({
                      value: o.value,
                      label: o.label,
                      detail: String(o.count),
                    })),
                  ]}
                />
                <SearchSelect
                  label={facets.subdivisionLabel}
                  name="state"
                  defaultValue={placeFilters.subdivision ?? ""}
                  disabled={facets.subdivisions.length === 0}
                  options={[
                    { value: "", label: "Any" },
                    ...facets.subdivisions.map((o) => ({
                      value: o.value,
                      label: o.label,
                      detail: String(o.count),
                    })),
                  ]}
                />
                <SearchSelect
                  label="Region"
                  name="region"
                  defaultValue={placeFilters.region ?? ""}
                  options={[
                    { value: "", label: "Any region" },
                    ...facets.regions.map((o) => ({
                      value: o.value,
                      label: o.label,
                      detail: String(o.count),
                    })),
                  ]}
                />
                <SearchSelect
                  label="City or town"
                  name="city"
                  defaultValue={placeFilters.city ?? ""}
                  disabled={facets.cities.length === 0}
                  options={[
                    { value: "", label: "Any" },
                    ...facets.cities.map((o) => ({
                      value: o.value,
                      label: o.label,
                      detail: String(o.count),
                    })),
                  ]}
                />
              </div>
              {facets.needsReview > 0 && (
                <label className={checkbox}>
                  <input
                    type="checkbox"
                    name="review"
                    value="1"
                    defaultChecked={placeFilters.review}
                    className="size-5"
                  />
                  Only ones whose location needs a check ({facets.needsReview})
                </label>
              )}
              <p className="text-body-sm text-ink-muted">
                Skip any step. To find a city directly, type it in Search.{" "}
                <Link href={`${base}/settings/regions`} className={link}>
                  Manage regions
                </Link>
              </p>
            </fieldset>
          )}
          <details open={showMore} className="space-y-4">
            <summary className="min-h-11 cursor-pointer py-2 text-label-lg font-semibold">
              More filters
            </summary>
            <div className="mt-2 grid gap-3 rounded-card border border-border-hairline bg-surface p-3 sm:grid-cols-2 sm:p-4">
              {kind !== "venue" && (
                <SelectField label="Type" name="category" defaultValue={filters.category}>
                  <option value="all">Everything</option>
                  {!kind && <option value="venue">Venues</option>}
                  {VENDOR_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </SelectField>
              )}
              <SelectField label="Progress" name="stage" defaultValue={stage}>
                <option value="all">Any stage</option>
                {PIPELINE_STAGES.filter((s) => MOVABLE_STAGES.includes(s.value)).map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </SelectField>
              <div className="grid gap-3 sm:col-span-full sm:grid-cols-2">
                {kind !== "vendor" && (
                  <TextField
                    label="Seats at least"
                    hint="Venues only."
                    name="seated"
                    inputMode="numeric"
                    autoComplete="off"
                    defaultValue={filters.minSeated?.toString() ?? ""}
                    error={errors.minSeated}
                  />
                )}
                <TextField
                  label={`Costs at most (${currency})`}
                  hint="Compares prices quoted for the whole event."
                  name="price"
                  inputMode="decimal"
                  autoComplete="off"
                  defaultValue={typeof query.price === "string" ? query.price : ""}
                  error={errors.maxPrice}
                />
              </div>
              <label className={checkbox}>
                <input
                  type="checkbox"
                  name="favorites"
                  value="1"
                  defaultChecked={filters.favoritesOnly}
                  className="size-5"
                />
                Favorites only
              </label>
              <label className={checkbox}>
                <input
                  type="checkbox"
                  name="unknown"
                  value="1"
                  defaultChecked={filters.includeUnknown}
                  className="size-5"
                />
                Also show ones where the price or capacity isn&apos;t known
              </label>
            </div>
          </details>
        </form>
      )}

      {all.length === 0 ? (
        <Card>
          <CardTitle>
            {kind ? `Save a ${kind} you love` : "Save a venue or vendor you love"}
          </CardTitle>
          <p className="mt-2 text-body-md text-ink-muted">
            Add a link or enter the details yourself. We don&apos;t list or rate businesses, so
            everything here comes from you.
          </p>
          {!canManage && (
            <p className="mt-3 text-body-md text-ink-muted">
              You can view this list. Ask the workspace owner to add venues and vendors.
            </p>
          )}
        </Card>
      ) : (
        <SelectionScope
          enabled={comparable}
          storageKey={`wedgood:compare:${access.wedding.id}:${kind}`}
          options={selectOptions}
          initial={picked}
        >
          <section aria-labelledby="results-heading" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 flex-col items-start">
                <h2 id="results-heading" className="font-serif text-headline-sm">
                  {filtered ? "Matching" : "Saved"}{" "}
                  <span className="text-body-md text-ink-muted" data-testid="result-count">
                    ({matches.length})
                  </span>
                </h2>
                {comparable && layout !== "table" && matches.length > 0 && (
                  <SelectAllCheckbox shownIds={shownIds} />
                )}
              </div>
              <ViewToggle
                label={
                  kind === "venue" ? "Venue view" : kind === "vendor" ? "Vendor view" : "Saved view"
                }
                path={path}
                query={viewQuery}
                view={layout}
              />
            </div>
            <div aria-live="polite" className="empty:hidden">
              {hiddenUnknown > 0 && (
                <p className="text-body-md text-ink-muted">
                  {hiddenUnknown} more {hiddenUnknown === 1 ? "has" : "have"} no price or capacity
                  to compare yet, so {hiddenUnknown === 1 ? "it isn't" : "they aren't"} shown.{" "}
                  <a href={`${path}?${withUnknown.toString()}`} className={link}>
                    Show {hiddenUnknown === 1 ? "it" : "them"} anyway
                  </a>
                </p>
              )}
            </div>
            {matches.length === 0 ? (
              <Card>
                <p className="text-body-md">Nothing matches those filters.</p>
                <p className="mt-2">
                  <a href={clearHref} className={link}>
                    Clear filters
                  </a>
                </p>
              </Card>
            ) : layout === "table" ? (
              <div className="space-y-2">
                {tableSort && (
                  <p
                    role="status"
                    className="flex flex-wrap items-center gap-x-3 text-body-sm text-ink-muted"
                  >
                    <span>
                      Sorted by{" "}
                      {
                        { name: "name", stage: "stage", price: "price", score: "score" }[
                          tableSort.key
                        ]
                      }
                      , {tableSort.dir === "asc" ? "ascending" : "descending"}
                    </span>
                    <Link
                      href={sortHref({ sort: null, dir: null })}
                      scroll={false}
                      className="inline-flex min-h-11 items-center font-semibold text-action-emphasis underline underline-offset-4"
                    >
                      Clear sort
                    </Link>
                  </p>
                )}
                <div
                  role="region"
                  aria-label={`${title} table`}
                  tabIndex={0}
                  data-view="table"
                  className="relative overflow-x-auto rounded-card border border-border-hairline bg-surface"
                >
                  <table className="w-full min-w-[52rem] border-collapse text-left text-body-sm">
                    <caption className="sr-only">{title}</caption>
                    <thead>
                      <tr className="border-b-2 border-border-control">
                        {comparable && (
                          <th
                            scope="col"
                            className="w-14 py-2.5 pl-3 text-label-sm font-semibold text-ink-muted uppercase"
                          >
                            <SelectAllCheckbox shownIds={shownIds} compact />
                          </th>
                        )}
                        {(
                          [
                            [
                              "name",
                              kind ? (kind === "venue" ? "Venue" : "Vendor") : "Venue or vendor",
                            ],
                            ["stage", "Stage"],
                            ["price", "Price and capacity"],
                            ["score", kind === "vendor" ? "Fit" : "Score and fit"],
                            ["source", "Source"],
                          ] as const
                        ).map(([key, label], i) => {
                          const on = tableSort?.key === key;
                          const canSort = key in sortReaders;
                          const next = nextSort(tableSort, key);
                          const Icon = on
                            ? tableSort.dir === "asc"
                              ? ArrowUp
                              : ArrowDown
                            : ChevronsUpDown;
                          return (
                            <th
                              key={key}
                              scope="col"
                              aria-sort={
                                on
                                  ? tableSort.dir === "asc"
                                    ? "ascending"
                                    : "descending"
                                  : undefined
                              }
                              className={cn(
                                "px-3 text-label-sm font-semibold text-ink-muted uppercase",
                                i === 0 && "pl-4",
                                !canSort && "py-2.5",
                              )}
                            >
                              {canSort ? (
                                <Link
                                  href={sortHref({ sort: key, dir: next.dir })}
                                  scroll={false}
                                  className={cn(
                                    "inline-flex min-h-11 items-center gap-1 whitespace-nowrap uppercase hover:text-ink",
                                    on && "text-ink",
                                  )}
                                >
                                  {label}
                                  <Icon
                                    aria-hidden="true"
                                    className={cn("size-3.5", !on && "opacity-50")}
                                  />
                                </Link>
                              ) : (
                                label
                              )}
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {tableRows.map((c) => (
                        <CandidateRow
                          key={c.id}
                          candidate={c}
                          workspaceId={access.wedding.id}
                          base={base}
                          currency={currency}
                          canManage={canManage}
                          layout="table"
                          showKind={kind === undefined}
                          comparable={comparable}
                          photoPreviews={photoPreviews}
                          targets={{ ...settings, regions: settings.planningPreferences.regions }}
                          scorecard={
                            c.kind === "venue"
                              ? {
                                  score: weightedScore(c.scores, weights),
                                  rank: ranks.get(c.id) ?? null,
                                }
                              : undefined
                          }
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div
                className={
                  layout === "list"
                    ? "overflow-hidden rounded-card border border-border-hairline bg-surface"
                    : undefined
                }
              >
                {layout === "list" && (
                  <div
                    aria-hidden="true"
                    className="hidden justify-between gap-x-6 border-b border-border-hairline bg-surface-sunken py-2 pr-1 pl-4 text-label-md font-semibold text-ink-muted lg:flex"
                  >
                    <span>
                      {kind ? (kind === "venue" ? "Venue" : "Vendor") : "Venue or vendor"}
                    </span>
                    <span className="mr-12 w-60">Price and capacity</span>
                  </div>
                )}
                <ul
                  className={
                    layout === "grid"
                      ? "grid gap-4 sm:grid-cols-2 2xl:grid-cols-3"
                      : "divide-y divide-border-hairline"
                  }
                >
                  {matches.map((c) => (
                    <CandidateRow
                      key={c.id}
                      candidate={c}
                      workspaceId={access.wedding.id}
                      base={base}
                      currency={currency}
                      canManage={canManage}
                      layout={layout}
                      showKind={kind === undefined}
                      comparable={comparable}
                      photoPreviews={photoPreviews}
                      targets={{ ...settings, regions: settings.planningPreferences.regions }}
                      scorecard={
                        c.kind === "venue"
                          ? {
                              score: weightedScore(c.scores, weights),
                              rank: ranks.get(c.id) ?? null,
                            }
                          : undefined
                      }
                    />
                  ))}
                </ul>
              </div>
            )}
            {comparable && (
              <SelectionBar
                options={selectOptions}
                shownIds={shownIds}
                comparePath={`${path}/compare`}
                kind={kind ?? "venue"}
                workspaceId={access.wedding.id}
                canManage={canManage}
                venueCategories={venueCategories.map((c) => c.label)}
              />
            )}
          </section>
        </SelectionScope>
      )}
    </div>
  );
}

/** Adds the selection (compare and bulk edits) only on the Venues and Vendors pages. */
function SelectionScope({
  enabled,
  children,
  ...props
}: {
  enabled: boolean;
  storageKey: string;
  options: SelectableCandidate[];
  initial: string[];
  children: ReactNode;
}) {
  return enabled ? <SelectionProvider {...props}>{children}</SelectionProvider> : children;
}
