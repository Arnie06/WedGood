import "server-only";
import type { CandidateKind, PriceBasis } from "@/domain/candidates/categories";
import { AVAILABILITY_OPTIONS, type Availability } from "@/domain/candidates/input";
import { isAddressSource, isReviewReason } from "@/domain/places/address";
import { countryByCode } from "@/domain/places/countries";
import type { SavedPlace } from "@/domain/places/resolve";
import { subdivisionByCode } from "@/domain/places/subdivisions";
import { SCORE_MAX, SCORE_MIN, type VenueScores } from "@/domain/venues/scorecard";
import { isPipelineStage, type PipelineStage } from "@/domain/proposals/stages";
import { createUserClient } from "@/server/supabase/server";

export type CandidateRecord = {
  id: string;
  kind: CandidateKind;
  category: string;
  venueCategory: string | null;
  photoId: string | null;
  name: string;
  sourceUrl: string | null;
  sourceCheckedOn: string | null;
  location: string | null;
  pricingDisplay: string | null;
  priceMinor: number | null;
  priceBasis: PriceBasis | null;
  priceCurrency: string | null;
  notes: string | null;
  isFavorite: boolean;
  seatedCapacity: number | null;
  ceremonyCapacity: number | null;
  generalEmail: string | null;
  contactName: string | null;
  contactEmail: string | null;
  /** Their own website, shown under Contact (not the page details were read from). */
  contactWebsite: string | null;
  maxGuests: number | null;
  availability: Availability | null;
  availabilityNote: string | null;
  /** Location fields, their sources and the couple's region (ADR-043). */
  place: SavedPlace;
  scores: VenueScores;
  version: number;
  stage: PipelineStage;
};

const VENUE_COLUMNS =
  "seated_capacity, ceremony_capacity, max_guests, availability, availability_note, score_vibe, score_cost_value, score_location, score_guest_experience, score_layout, score_flexibility, score_service";

type VenueRow = {
  seated_capacity: number | null;
  ceremony_capacity: number | null;
  max_guests: number | null;
  availability: string | null;
  availability_note: string | null;
  score_vibe: number | null;
  score_cost_value: number | null;
  score_location: number | null;
  score_guest_experience: number | null;
  score_layout: number | null;
  score_flexibility: number | null;
  score_service: number | null;
};

function score(value: number | null | undefined): number | null {
  return typeof value === "number" && value >= SCORE_MIN && value <= SCORE_MAX ? value : null;
}

export function venueScores(v: Partial<VenueRow> | null | undefined): VenueScores {
  return {
    vibe: score(v?.score_vibe),
    costValue: score(v?.score_cost_value),
    location: score(v?.score_location),
    guestExperience: score(v?.score_guest_experience),
    layout: score(v?.score_layout),
    flexibility: score(v?.score_flexibility),
    service: score(v?.score_service),
  };
}

const PLACE_COLUMNS =
  "country_code, subdivision_code, locality_name, locality_place_id, admin2_name, street_address, postal_code, address_source, address_original, address_source_url, address_review_reason, region_id";

type PlaceRow = {
  country_code: string | null;
  subdivision_code: string | null;
  locality_name: string | null;
  locality_place_id: string | null;
  admin2_name: string | null;
  street_address: string | null;
  postal_code: string | null;
  address_source: string | null;
  address_original: string | null;
  address_source_url: string | null;
  address_review_reason: string | null;
  region_id: string | null;
};

/** The stored location, read defensively: an unknown code is treated as absent. */
export function savedPlace(r: PlaceRow & { location: string | null }): SavedPlace {
  const country = countryByCode(r.country_code)?.code ?? null;
  const sub = subdivisionByCode(r.subdivision_code);
  return {
    fields: {
      street: r.street_address,
      locality: r.locality_name,
      postalCode: r.postal_code,
      countryCode: country,
      // A code outside our tables (still valid ISO) is kept as stored.
      subdivisionCode: sub?.code ?? r.subdivision_code,
    },
    placeId: r.locality_place_id,
    admin2: r.admin2_name,
    source: isAddressSource(r.address_source) ? r.address_source : null,
    original: r.address_original,
    sourceUrl: r.address_source_url,
    reviewReason: isReviewReason(r.address_review_reason) ? r.address_review_reason : null,
    regionId: r.region_id,
    location: r.location,
  };
}

const COLUMNS = `id, kind, category, name, source_url, source_checked_on, location, pricing_display, price_minor, price_basis, price_currency, notes, is_favorite, version, stage, venue_category, photo_key, general_email, contact_name, contact_email, contact_website, ${PLACE_COLUMNS}, venues(${VENUE_COLUMNS})`;

type Row = PlaceRow & {
  id: string;
  kind: string;
  category: string;
  venue_category: string | null;
  photo_key: string | null;
  name: string;
  source_url: string | null;
  source_checked_on: string | null;
  location: string | null;
  pricing_display: string | null;
  price_minor: number | null;
  price_basis: string | null;
  price_currency: string | null;
  notes: string | null;
  is_favorite: boolean;
  version: number;
  stage: string;
  general_email: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_website: string | null;
  venues: VenueRow | null | VenueRow[];
};

function map(r: Row): CandidateRecord {
  const venue = Array.isArray(r.venues) ? r.venues[0] : r.venues;
  return {
    id: r.id,
    kind: r.kind === "venue" ? "venue" : "vendor",
    category: r.category,
    venueCategory: r.venue_category,
    photoId: r.photo_key?.split("/").at(-1) ?? null,
    name: r.name,
    sourceUrl: r.source_url,
    sourceCheckedOn: r.source_checked_on,
    location: r.location,
    pricingDisplay: r.pricing_display,
    priceMinor: r.price_minor,
    priceBasis: r.price_basis === "total" || r.price_basis === "per_guest" ? r.price_basis : null,
    priceCurrency: r.price_currency,
    notes: r.notes,
    isFavorite: r.is_favorite,
    seatedCapacity: venue?.seated_capacity ?? null,
    ceremonyCapacity: venue?.ceremony_capacity ?? null,
    generalEmail: r.general_email,
    contactName: r.contact_name,
    contactEmail: r.contact_email,
    contactWebsite: r.contact_website,
    maxGuests: venue?.max_guests ?? null,
    availability: AVAILABILITY_OPTIONS.find((o) => o.value === venue?.availability)?.value ?? null,
    availabilityNote: venue?.availability_note ?? null,
    place: savedPlace(r),
    scores: venueScores(venue),
    version: r.version,
    stage: isPipelineStage(r.stage) ? r.stage : "saved",
  };
}

/** Non-archived candidates. RLS limits this to members; callers also use requireWorkspace. */
export async function loadCandidates(workspaceId: string): Promise<CandidateRecord[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("candidates")
    .select(COLUMNS)
    .eq("wedding_id", workspaceId)
    .is("archived_at", null)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) throw new Error("Could not load saved venues and vendors");
  return (data as unknown as Row[]).map(map);
}

export async function loadCandidate(
  workspaceId: string,
  candidateId: string,
): Promise<CandidateRecord | null> {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("candidates")
    .select(COLUMNS)
    .eq("wedding_id", workspaceId)
    .eq("id", candidateId)
    .is("archived_at", null)
    .maybeSingle();
  if (error) throw new Error("Could not load this venue or vendor");
  return data ? map(data as unknown as Row) : null;
}

/** Candidates by id, archived ones included, for comparisons that outlive an archive. */
export async function loadCandidatesByIds(
  workspaceId: string,
  ids: readonly string[],
): Promise<CandidateRecord[]> {
  if (ids.length === 0) return [];
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("candidates")
    .select(COLUMNS)
    .eq("wedding_id", workspaceId)
    .in("id", [...ids]);
  if (error) throw new Error("Could not load these venues and vendors");
  return (data as unknown as Row[]).map(map);
}

export async function loadVenueCategories(workspaceId: string): Promise<(string | null)[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("candidates")
    .select("venue_category")
    .eq("wedding_id", workspaceId)
    .eq("kind", "venue")
    .is("archived_at", null)
    .not("venue_category", "is", null);
  if (error) throw new Error("Could not load venue categories");
  return data.map((venue) => venue.venue_category);
}

/** Every non-archived venue's ratings, for ranking one venue against the others. */
export async function loadVenueScoreboard(
  workspaceId: string,
): Promise<{ id: string; scores: VenueScores }[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("candidates")
    .select(
      "id, venues!inner(score_vibe, score_cost_value, score_location, score_guest_experience, score_layout, score_flexibility, score_service)",
    )
    .eq("wedding_id", workspaceId)
    .eq("kind", "venue")
    .is("archived_at", null)
    .limit(500);
  if (error) throw new Error("Could not load venue scores");
  return data.map((r) => ({
    id: r.id,
    scores: venueScores(Array.isArray(r.venues) ? r.venues[0] : r.venues),
  }));
}
