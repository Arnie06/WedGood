"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  parseCandidateInput,
  type CandidateField,
  type CandidateInput,
  type RawCandidateInput,
} from "@/domain/candidates/input";
import { parseScores, SCORE_KEYS, type ScoreKey } from "@/domain/venues/scorecard";
import { ForbiddenError, requireCapability } from "@/server/auth/workspace-guard";
import { createUserClient } from "@/server/supabase/server";
import { loadWeddingSettings } from "@/server/workspace/queries";
import { friendlyCandidateError } from "./errors";
import { MAX_IMAGE_BYTES, validateImageBytes, type ImageMime } from "@/domain/design/board";
import {
  importCandidatePhoto,
  readCandidatePresentation,
  writeCandidatePresentation,
} from "./photo";
import { loadCandidate } from "./queries";
import { PLACE_FIELDS } from "@/domain/places/input";
import type { SavedPlace } from "@/domain/places/resolve";
import { resolveCandidatePlace } from "@/server/places/resolve";

/** "photo" is the optional photo sent with Add (from the website lookup or an upload). */
export type CandidateFormField = CandidateField | "photo";

export type CandidateActionState =
  | { status: "idle" }
  | { status: "ok"; message: string }
  | {
      status: "error";
      message: string;
      fieldErrors: Partial<Record<CandidateFormField, string>>;
      values: RawCandidateInput;
    };

const uuid = z.uuid();
const version = z.coerce.number().int().min(1);
const idemKey = z.string().min(8).max(128);
const kindSchema = z.enum(["venue", "vendor"]);

function fail(
  message: string,
  fieldErrors: Partial<Record<CandidateFormField, string>> = {},
  values: RawCandidateInput = {},
): CandidateActionState {
  return { status: "error", message, fieldErrors, values };
}

async function authorize(workspaceId: string) {
  try {
    const access = await requireCapability(workspaceId, "vendors.manage");
    return access.user.id;
  } catch (error) {
    if (error instanceof ForbiddenError) return null;
    throw error;
  }
}

function denied() {
  return fail(friendlyCandidateError({ code: "42501" }));
}

function refresh(workspaceId: string) {
  revalidatePath(`/app/${workspaceId}`, "layout");
}

const FIELDS: CandidateField[] = [
  "name",
  "category",
  "venueCategory",
  "sourceUrl",
  "sourceCheckedOn",
  ...PLACE_FIELDS,
  "pricingDisplay",
  "price",
  "priceBasis",
  "notes",
  "seatedCapacity",
  "ceremonyCapacity",
  "generalEmail",
  "contactName",
  "contactEmail",
  "contactWebsite",
  "maxGuests",
  "availability",
  "availabilityNote",
];

function readValues(form: FormData): RawCandidateInput {
  const out: RawCandidateInput = {};
  for (const f of FIELDS) {
    const v = form.get(f);
    out[f] = typeof v === "string" ? v : "";
  }
  return out;
}

/** Only sends arguments that carry a value, so unknown stays null in the database. */
function rpcFields(v: CandidateInput, place: SavedPlace) {
  return {
    p_name: v.name,
    p_category: v.category,
    ...(v.sourceUrl !== null && { p_source_url: v.sourceUrl }),
    ...(v.sourceCheckedOn !== null && { p_source_checked_on: v.sourceCheckedOn }),
    ...(place.location !== null && { p_location: place.location }),
    ...(v.pricingDisplay !== null && { p_pricing_display: v.pricingDisplay }),
    ...(v.priceMinor !== null && { p_price_minor: v.priceMinor }),
    ...(v.priceBasis !== null && { p_price_basis: v.priceBasis }),
    ...(v.notes !== null && { p_notes: v.notes }),
    ...(v.seatedCapacity !== null && { p_seated_capacity: v.seatedCapacity }),
    ...(v.ceremonyCapacity !== null && { p_ceremony_capacity: v.ceremonyCapacity }),
  };
}

function profileFields(v: CandidateInput, place: SavedPlace) {
  const f = place.fields;
  return {
    ...(v.generalEmail !== null && { p_general_email: v.generalEmail }),
    ...(v.contactName !== null && { p_contact_name: v.contactName }),
    ...(v.contactEmail !== null && { p_contact_email: v.contactEmail }),
    ...(v.contactWebsite !== null && { p_contact_website: v.contactWebsite }),
    // The form always shows a venue's category, so a blank one clears it.
    ...(v.category === "venue" && {
      p_set_venue_category: true,
      ...(v.venueCategory !== null && { p_venue_category: v.venueCategory }),
    }),
    ...(v.maxGuests !== null && { p_max_guests: v.maxGuests }),
    ...(v.availability !== null && { p_availability: v.availability }),
    ...(v.availabilityNote !== null && { p_availability_note: v.availabilityNote }),
    ...(f.countryCode !== null && { p_country_code: f.countryCode }),
    ...(f.subdivisionCode !== null && { p_subdivision_code: f.subdivisionCode }),
    ...(f.locality !== null && { p_locality_name: f.locality }),
    ...(place.placeId !== null && { p_locality_place_id: place.placeId }),
    ...(place.admin2 !== null && { p_admin2_name: place.admin2 }),
    ...(f.street !== null && { p_street_address: f.street }),
    ...(f.postalCode !== null && { p_postal_code: f.postalCode }),
    ...(place.source !== null && { p_address_source: place.source }),
    ...(place.original !== null && { p_address_original: place.original }),
    ...(place.sourceUrl !== null && { p_address_source_url: place.sourceUrl }),
    ...(place.reviewReason !== null && { p_address_review_reason: place.reviewReason }),
    ...(place.regionId !== null && { p_region_id: place.regionId }),
  };
}

type PhotoChoice =
  | { ok: true; image: { bytes: Uint8Array; mime: ImageMime } | null; fromWebsite: boolean }
  | { ok: false; error: string };

/**
 * The photo chosen in the Add form: the website photo the lookup found (sent back as a
 * file so the saved photo is the one previewed) or the member's own upload. Validated by
 * its bytes exactly like any other upload; the browser's label is not trusted.
 */
async function readPhotoChoice(form: FormData): Promise<PhotoChoice> {
  const file = form.get("photo");
  const fromWebsite = form.get("photoSource") === "website";
  if (!(file instanceof File) || file.size === 0) return { ok: true, image: null, fromWebsite };
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: "Choose an image up to 5 MB." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const checked = validateImageBytes(bytes, file.type);
  if (!checked.ok) return { ok: false, error: checked.reason };
  return { ok: true, image: { bytes, mime: checked.mime }, fromWebsite };
}

/** Said after a save when the location needs a look, so the member knows to check it. */
function placeNote(place: SavedPlace): string {
  return place.reviewReason ? " The location needs a check: open the record to confirm it." : "";
}

type UserClient = Awaited<ReturnType<typeof createUserClient>>;

/**
 * After a new candidate is saved: store the photo chosen in the form, or, when none was
 * chosen and the member did not turn the website photo down, try the saved website once
 * (ADR-034). The details are already saved either way; the message says honestly whether
 * a photo was added so the member knows to upload one.
 */
async function attachNewPhoto(
  supabase: UserClient,
  actorId: string,
  input: {
    workspaceId: string;
    candidateId: string;
    kind: "venue" | "vendor";
    sourceUrl: string | null;
    photo: Extract<PhotoChoice, { ok: true }>;
    skipWebsite: boolean;
  },
): Promise<string> {
  const { image, fromWebsite } = input.photo;
  if (!image && (input.skipWebsite || !input.sourceUrl)) return "Saved to your list.";
  // Saving contact or venue details bumps the version, so read the one the save left.
  const { data: current } = await supabase
    .from("candidates")
    .select("version")
    .eq("wedding_id", input.workspaceId)
    .eq("id", input.candidateId)
    .maybeSingle();
  const target = {
    workspaceId: input.workspaceId,
    candidateId: input.candidateId,
    version: current?.version ?? 1,
    kind: input.kind,
  };
  const { data: candidate } = await readCandidatePresentation(supabase, target);
  // A retried Add (same idempotency key) returns the existing record, which may already
  // have a photo; leave it alone. The RPC also refuses to replace one (fill-empty).
  if (candidate?.kind !== input.kind || candidate.photo_key) return "Saved to your list.";
  const noPhoto = "Saved to your list. We couldn't add a photo, so you can upload one on its page.";
  if (image) {
    const problem = await writeCandidatePresentation(supabase, target, { image, fillEmpty: true });
    if (problem) return noPhoto;
    return fromWebsite
      ? "Saved to your list with the website photo."
      : "Saved to your list with your photo.";
  }
  if (!candidate.source_url || candidate.source_url !== input.sourceUrl)
    return "Saved to your list.";
  const problem = await importCandidatePhoto(supabase, actorId, {
    ...target,
    sourceUrl: candidate.source_url,
  });
  return problem
    ? "Saved to your list. We couldn't find a usable photo on their website, so you can upload one on its page."
    : "Saved to your list with a website photo.";
}

export async function createCandidate(
  _: CandidateActionState,
  form: FormData,
): Promise<CandidateActionState> {
  const values = readValues(form);
  const ids = z.object({ workspaceId: uuid, kind: kindSchema, key: idemKey }).safeParse({
    workspaceId: form.get("workspaceId"),
    kind: form.get("kind"),
    key: form.get("idempotencyKey"),
  });
  if (!ids.success) return fail("Reload the page and try again.", {}, values);
  const actorId = await authorize(ids.data.workspaceId);
  if (!actorId) return denied();

  const settings = await loadWeddingSettings(ids.data.workspaceId);
  const parsed = parseCandidateInput(ids.data.kind, settings.baseCurrency, values);
  const photo = await readPhotoChoice(form);
  if (!parsed.ok || !photo.ok) {
    return fail(
      "Please check the highlighted details.",
      { ...(parsed.ok ? {} : parsed.errors), ...(photo.ok ? {} : { photo: photo.error }) },
      values,
    );
  }

  const place = await resolveCandidatePlace(parsed.value.place, null);
  const supabase = await createUserClient();
  const { data: candidateId, error } = await supabase.rpc("create_candidate_with_profile", {
    p_wedding: ids.data.workspaceId,
    p_kind: ids.data.kind,
    p_idempotency_key: ids.data.key,
    ...rpcFields(parsed.value, place),
    ...profileFields(parsed.value, place),
  });
  if (error) return fail(friendlyCandidateError(error), {}, values);
  const message = await attachNewPhoto(supabase, actorId, {
    workspaceId: ids.data.workspaceId,
    candidateId,
    kind: ids.data.kind,
    sourceUrl: parsed.value.sourceUrl,
    photo,
    skipWebsite: form.get("skipWebsitePhoto") === "1",
  });
  refresh(ids.data.workspaceId);
  return { status: "ok", message: message + placeNote(place) };
}

export async function updateCandidate(
  _: CandidateActionState,
  form: FormData,
): Promise<CandidateActionState> {
  const values = readValues(form);
  const ids = z
    .object({ workspaceId: uuid, candidateId: uuid, kind: kindSchema, version })
    .safeParse({
      workspaceId: form.get("workspaceId"),
      candidateId: form.get("candidateId"),
      kind: form.get("kind"),
      version: form.get("version"),
    });
  if (!ids.success) return fail("Reload the page and try again.", {}, values);
  const actorId = await authorize(ids.data.workspaceId);
  if (!actorId) return denied();

  const settings = await loadWeddingSettings(ids.data.workspaceId);
  const parsed = parseCandidateInput(ids.data.kind, settings.baseCurrency, values);
  const photo = await readPhotoChoice(form);
  const removePhoto = form.get("removePhoto") === "1";
  if (!parsed.ok || !photo.ok) {
    return fail(
      "Please check the highlighted details.",
      { ...(parsed.ok ? {} : parsed.errors), ...(photo.ok ? {} : { photo: photo.error }) },
      values,
    );
  }

  const supabase = await createUserClient();
  const sourceUrl = parsed.value.sourceUrl;
  const { data: prior } = sourceUrl
    ? await readCandidatePresentation(supabase, ids.data)
    : { data: null };
  // The stored location decides what an unchanged address keeps; the RPC's version check
  // still refuses the save if the record moved on after this read.
  const before = await loadCandidate(ids.data.workspaceId, ids.data.candidateId);
  const place = await resolveCandidatePlace(parsed.value.place, before?.place ?? null);
  const { data: savedVersion, error } = await supabase.rpc("save_candidate_details", {
    p_wedding: ids.data.workspaceId,
    p_candidate: ids.data.candidateId,
    p_expected_version: ids.data.version,
    ...rpcFields(parsed.value, place),
    ...profileFields(parsed.value, place),
  });
  if (error) return fail(friendlyCandidateError(error), {}, values);

  let message = "Changes saved.";
  const target = { ...ids.data, version: savedVersion };
  if (photo.image || removePhoto) {
    // Storage cannot join the details transaction, so the photo follows it under the new
    // version; if it fails, the details stay saved and the message says so.
    const problem = await writeCandidatePresentation(
      supabase,
      target,
      photo.image ? { image: photo.image } : { remove: true },
    );
    message = problem
      ? `Changes saved, but the photo was not: ${problem}`
      : photo.image
        ? "Changes saved with the new photo."
        : "Changes saved. Photo removed.";
  } else if (
    form.get("skipWebsitePhoto") !== "1" &&
    sourceUrl &&
    prior?.kind === ids.data.kind &&
    !prior.photo_key &&
    prior.source_url !== sourceUrl
  ) {
    const problem = await importCandidatePhoto(supabase, actorId, { ...target, sourceUrl });
    if (!problem) message = "Changes saved. Website photo added.";
  }
  refresh(ids.data.workspaceId);
  return { status: "ok", message: message + placeNote(place) };
}

export async function setCandidateFavorite(
  _: CandidateActionState,
  form: FormData,
): Promise<CandidateActionState> {
  const parsed = z
    .object({ workspaceId: uuid, candidateId: uuid, favorite: z.enum(["true", "false"]) })
    .safeParse({
      workspaceId: form.get("workspaceId"),
      candidateId: form.get("candidateId"),
      favorite: form.get("favorite"),
    });
  if (!parsed.success) return fail("Reload the page and try again.");
  if (!(await authorize(parsed.data.workspaceId))) return denied();

  const supabase = await createUserClient();
  const { error } = await supabase.rpc("set_candidate_favorite", {
    p_wedding: parsed.data.workspaceId,
    p_candidate: parsed.data.candidateId,
    p_favorite: parsed.data.favorite === "true",
  });
  if (error) return fail(friendlyCandidateError(error));
  refresh(parsed.data.workspaceId);
  return {
    status: "ok",
    message: parsed.data.favorite === "true" ? "Added to favorites." : "Removed from favorites.",
  };
}

export async function archiveCandidate(
  _: CandidateActionState,
  form: FormData,
): Promise<CandidateActionState> {
  const parsed = z.object({ workspaceId: uuid, candidateId: uuid, version }).safeParse({
    workspaceId: form.get("workspaceId"),
    candidateId: form.get("candidateId"),
    version: form.get("version"),
  });
  if (!parsed.success) return fail("Reload the page and try again.");
  if (!(await authorize(parsed.data.workspaceId))) return denied();

  const supabase = await createUserClient();
  const { error } = await supabase.rpc("archive_candidate", {
    p_wedding: parsed.data.workspaceId,
    p_candidate: parsed.data.candidateId,
    p_expected_version: parsed.data.version,
  });
  if (error) return fail(friendlyCandidateError(error));
  refresh(parsed.data.workspaceId);
  redirect(`/app/${parsed.data.workspaceId}/discover`);
}

export type VenueScoresState =
  | { status: "idle" }
  | { status: "ok"; message: string }
  | {
      status: "error";
      message: string;
      fieldErrors: Partial<Record<ScoreKey, string>>;
      values: Partial<Record<ScoreKey, string>>;
    };

export async function saveVenueScores(
  _: VenueScoresState,
  form: FormData,
): Promise<VenueScoresState> {
  const values = Object.fromEntries(
    SCORE_KEYS.map((k) => {
      const v = form.get(k);
      return [k, typeof v === "string" ? v : ""];
    }),
  ) as Partial<Record<ScoreKey, string>>;
  const fault = (message: string, fieldErrors: Partial<Record<ScoreKey, string>> = {}) =>
    ({ status: "error", message, fieldErrors, values }) as const;
  const ids = z.object({ workspaceId: uuid, candidateId: uuid, version }).safeParse({
    workspaceId: form.get("workspaceId"),
    candidateId: form.get("candidateId"),
    version: form.get("version"),
  });
  if (!ids.success) return fault("Reload the page and try again.");
  if (!(await authorize(ids.data.workspaceId)))
    return fault(friendlyCandidateError({ code: "42501" }));
  const parsed = parseScores(values);
  if (!parsed.ok) return fault("Please check the highlighted ratings.", parsed.errors);

  const s = parsed.value;
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("set_venue_scores", {
    p_wedding: ids.data.workspaceId,
    p_candidate: ids.data.candidateId,
    p_expected_version: ids.data.version,
    ...(s.vibe !== null && { p_vibe: s.vibe }),
    ...(s.costValue !== null && { p_cost_value: s.costValue }),
    ...(s.location !== null && { p_location: s.location }),
    ...(s.guestExperience !== null && { p_guest_experience: s.guestExperience }),
    ...(s.layout !== null && { p_layout: s.layout }),
    ...(s.flexibility !== null && { p_flexibility: s.flexibility }),
    ...(s.service !== null && { p_service: s.service }),
  });
  if (error) return fault(friendlyCandidateError(error));
  refresh(ids.data.workspaceId);
  return { status: "ok", message: "Ratings saved." };
}
