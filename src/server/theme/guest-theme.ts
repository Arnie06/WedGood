import "server-only";
import { parseGuestTheme, type GuestTheme } from "@/domain/display/theme";
import { createAdminClient } from "@/server/supabase/admin";
import { createUserClient } from "@/server/supabase/server";

/** The look of this wedding's guest pages (ADR-041), for a signed-in member. RLS limits the read. */
export async function loadGuestTheme(workspaceId: string): Promise<GuestTheme> {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from("weddings")
    .select("guest_theme")
    .eq("id", workspaceId)
    .maybeSingle();
  if (error) throw new Error("Could not load the guest page appearance");
  return parseGuestTheme(data?.guest_theme);
}

/**
 * The same, for an RSVP page. The wedding id must come from an invitation the server has already
 * validated; the RPC is service-role only and returns nothing but the theme. Any failure falls back
 * to the light default rather than failing the guest's page.
 */
export async function publicGuestTheme(workspaceId: string): Promise<GuestTheme> {
  const admin = createAdminClient();
  if (!admin) return parseGuestTheme(undefined);
  const { data, error } = await admin.rpc("public_guest_theme", { p_wedding: workspaceId });
  return parseGuestTheme(error ? undefined : data);
}
