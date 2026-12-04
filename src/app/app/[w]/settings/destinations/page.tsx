import { redirect } from "next/navigation";

/** Destinations became Regions in Settings; old links keep working. */
export default async function OldRegionsLink({ params }: { params: Promise<{ w: string }> }) {
  redirect(`/app/${(await params).w}/settings/regions`);
}
