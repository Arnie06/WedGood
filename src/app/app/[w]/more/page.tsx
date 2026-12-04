import { redirect } from "next/navigation";

/** The live More page was retired; the section menus replace it (ADR-042). */
export default async function MorePage({ params }: { params: Promise<{ w: string }> }) {
  redirect(`/app/${(await params).w}`);
}
