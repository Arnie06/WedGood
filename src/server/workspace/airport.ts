"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { parseAirportTravelMinutes } from "@/domain/wedding/airport";
import { ForbiddenError, requireCapability } from "@/server/auth/workspace-guard";
import { createUserClient } from "@/server/supabase/server";
import { friendlyWorkspaceError } from "./errors";

export type AirportState =
  | { status: "idle" }
  | { status: "ok"; message: string }
  | { status: "error"; message: string; value: string; fieldError?: string };

export async function saveAirportDetails(_: AirportState, form: FormData): Promise<AirportState> {
  const raw = form.get("minutes");
  const value = typeof raw === "string" ? raw : "";
  const fail = (message: string, fieldError?: string): AirportState => ({
    status: "error",
    message,
    value,
    ...(fieldError && { fieldError }),
  });
  const ids = z
    .object({ workspaceId: z.uuid(), version: z.coerce.number().int().min(1) })
    .safeParse({
      workspaceId: form.get("workspaceId"),
      version: form.get("version"),
    });
  if (!ids.success) return fail("Reload the page and try again.");
  const { workspaceId, version } = ids.data;
  try {
    await requireCapability(workspaceId, "settings.edit");
  } catch (error) {
    if (error instanceof ForbiddenError) return fail(friendlyWorkspaceError({ code: "42501" }));
    throw error;
  }
  const parsed = parseAirportTravelMinutes(value);
  if (!parsed.ok) return fail("Check the travel time.", parsed.error);
  const supabase = await createUserClient();
  // Preserve previously recorded names and mileage when the travel time is edited.
  const { data: previous, error: readError } = await supabase
    .from("weddings")
    .select("nearest_airport, airport_distance_miles")
    .eq("id", workspaceId)
    .eq("version", version)
    .maybeSingle();
  if (readError || !previous) return fail(friendlyWorkspaceError(readError ?? { code: "55000" }));
  const { error } = await supabase.rpc("update_wedding_airport", {
    p_wedding: workspaceId,
    p_expected_version: version,
    ...(previous.nearest_airport !== null && { p_airport: previous.nearest_airport }),
    ...(previous.airport_distance_miles !== null && { p_miles: previous.airport_distance_miles }),
    ...(parsed.minutes !== null && { p_minutes: parsed.minutes }),
  });
  if (error) return fail(friendlyWorkspaceError(error));
  revalidatePath(`/app/${workspaceId}`, "layout");
  return { status: "ok", message: "Airport travel time saved." };
}
