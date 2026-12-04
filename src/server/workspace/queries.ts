import "server-only";
import { notFound } from "next/navigation";
import {
  planningPreferencesSchema,
  type PlanningPreferences,
} from "@/domain/wedding/planning-preferences";
import type { ScoreWeights } from "@/domain/venues/scorecard";
import { createUserClient } from "@/server/supabase/server";

export type WeddingSettingsRow = {
  id: string;
  name: string;
  date: string | null;
  timezone: string;
  baseCurrency: string;
  targetBudgetMinor: number | null;
  targetGuestCount: number | null;
  location: string | null;
  partnerOneName: string | null;
  partnerTwoName: string | null;
  planningPreferences: PlanningPreferences;
  airportTravelMinutes: number | null;
  venueScoreWeights: ScoreWeights;
  version: number;
};

/** Drops keys this version no longer knows, so one retired preference can't hide the rest. */
function knownPlanningKeys(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const known = new Set(Object.keys(planningPreferencesSchema.shape));
  return Object.fromEntries(Object.entries(value).filter(([key]) => known.has(key)));
}

/** RLS limits this to workspaces the caller belongs to; callers also use requireWorkspace. */
export async function loadWeddingSettings(workspaceId: string): Promise<WeddingSettingsRow> {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("weddings")
    .select(
      "id, name, date, timezone, base_currency, target_budget_minor, target_guest_count, location, partner_one_name, partner_two_name, version, preferences, airport_travel_minutes, venue_weight_vibe, venue_weight_cost_value, venue_weight_location, venue_weight_guest_experience, venue_weight_layout, venue_weight_flexibility, venue_weight_service",
    )
    .eq("id", workspaceId)
    .maybeSingle();
  if (error) throw new Error("Could not load wedding details");
  if (!data) notFound();
  return {
    id: data.id,
    name: data.name,
    date: data.date,
    timezone: data.timezone,
    baseCurrency: data.base_currency,
    targetBudgetMinor: data.target_budget_minor,
    targetGuestCount: data.target_guest_count,
    location: data.location,
    partnerOneName: data.partner_one_name,
    partnerTwoName: data.partner_two_name,
    airportTravelMinutes: data.airport_travel_minutes,
    venueScoreWeights: {
      vibe: data.venue_weight_vibe,
      costValue: data.venue_weight_cost_value,
      location: data.venue_weight_location,
      guestExperience: data.venue_weight_guest_experience,
      layout: data.venue_weight_layout,
      flexibility: data.venue_weight_flexibility,
      service: data.venue_weight_service,
    },
    planningPreferences:
      planningPreferencesSchema.safeParse(
        knownPlanningKeys(
          data.preferences &&
            typeof data.preferences === "object" &&
            !Array.isArray(data.preferences)
            ? data.preferences.planning
            : undefined,
        ),
      ).data ?? {},
    version: data.version,
  };
}

/** Cheap head-only counts for the home page prompts. RLS limits them to this member's workspace. */
export async function loadHomeCounts(
  workspaceId: string,
): Promise<{ venueCount: number; guestCount: number }> {
  const supabase = await createUserClient();
  const [venues, guests] = await Promise.all([
    supabase
      .from("candidates")
      .select("id", { count: "exact", head: true })
      .eq("wedding_id", workspaceId)
      .eq("kind", "venue")
      .is("archived_at", null),
    supabase
      .from("guests")
      .select("id", { count: "exact", head: true })
      .eq("wedding_id", workspaceId)
      .is("archived_at", null),
  ]);
  if (venues.error || guests.error) throw new Error("Could not load planning counts");
  return { venueCount: venues.count ?? 0, guestCount: guests.count ?? 0 };
}
