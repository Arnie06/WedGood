"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  planningPreferencesSchema,
  planningTextFields,
} from "@/domain/wedding/planning-preferences";
import { parseWeights, SCORE_KEYS, type ScoreKey } from "@/domain/venues/scorecard";
import { ForbiddenError, requireCapability } from "@/server/auth/workspace-guard";
import { createUserClient } from "@/server/supabase/server";
import { friendlyWorkspaceError } from "./errors";

type PreferenceKey = keyof z.infer<typeof planningPreferencesSchema>;
type FormValues = Partial<Record<PreferenceKey | ScoreKey, string>>;
export type PlanningPreferencesState =
  | { status: "idle" }
  | { status: "ok"; message: string }
  | {
      status: "error";
      message: string;
      values: FormValues;
      errors: FormValues;
      /** Set when the venue weights don't add up to 100. */
      weightTotal?: string | undefined;
    };

const ids = z.object({ workspaceId: z.uuid(), version: z.coerce.number().int().min(1) });

/** Planning preferences and venue scoring weights, saved together in one transaction. */
export async function savePlanningPreferences(
  _: PlanningPreferencesState,
  form: FormData,
): Promise<PlanningPreferencesState> {
  const read = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value.trim() : "";
  };
  const values: FormValues = Object.fromEntries(
    [...planningTextFields.map(({ key }) => key), "airportMinutes", ...SCORE_KEYS].map((key) => [
      key,
      read(key),
    ]),
  );
  const fail = (
    message: string,
    errors: FormValues = {},
    weightTotal?: string,
  ): PlanningPreferencesState => ({ status: "error", message, values, errors, weightTotal });

  const airport = values.airportMinutes ?? "";
  const preferences = planningPreferencesSchema.safeParse({
    ...Object.fromEntries(planningTextFields.map(({ key }) => [key, values[key] || undefined])),
    airportMinutes: airport ? (/^\d{1,3}$/.test(airport) ? Number(airport) : NaN) : undefined,
  });
  const weights = parseWeights(values);
  const target = ids.safeParse({
    workspaceId: form.get("workspaceId"),
    version: form.get("version"),
  });
  if (!target.success) return fail("Reload the page and try again.");

  const errors: FormValues = {};
  if (!preferences.success) {
    for (const { path } of preferences.error.issues) {
      const key = path[0] as PreferenceKey;
      errors[key] =
        key === "airportMinutes"
          ? "Enter a whole number from 1 to 720."
          : "Use 600 characters or fewer.";
    }
  }
  if (!weights.ok) Object.assign(errors, weights.errors);
  if (!preferences.success || !weights.ok) {
    const total = weights.ok ? undefined : (weights.total ?? undefined);
    return fail(total ?? "Check the highlighted preferences.", errors, total);
  }

  const { workspaceId, version } = target.data;
  try {
    await requireCapability(workspaceId, "settings.edit");
  } catch (error) {
    if (error instanceof ForbiddenError) return fail(friendlyWorkspaceError({ code: "42501" }));
    throw error;
  }
  const w = weights.value;
  const supabase = await createUserClient();
  const { error } = await supabase.rpc("update_planning_preferences_and_weights", {
    p_wedding: workspaceId,
    p_expected_version: version,
    p_preferences: preferences.data,
    p_vibe: w.vibe,
    p_cost_value: w.costValue,
    p_location: w.location,
    p_guest_experience: w.guestExperience,
    p_layout: w.layout,
    p_flexibility: w.flexibility,
    p_service: w.service,
  });
  if (error) return fail(friendlyWorkspaceError(error));
  revalidatePath(`/app/${workspaceId}`, "layout");
  return { status: "ok", message: "Planning preferences saved." };
}
