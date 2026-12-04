import "server-only";
import { cache } from "react";
import { sortRegions, type Region } from "@/domain/places/regions";
import { createUserClient } from "@/server/supabase/server";

/** This wedding's regions, by name. RLS limits rows to members; the filter keeps it to one wedding. */
export const loadRegions = cache(async (workspaceId: string): Promise<Region[]> => {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("regions")
    .select("id, name, version")
    .eq("wedding_id", workspaceId)
    .limit(500);
  if (error) throw new Error("Could not load regions");
  return sortRegions(data);
});
