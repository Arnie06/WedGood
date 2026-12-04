import { redirect } from "next/navigation";

/** Promote was renamed Guests (ADR-042). */
export default async function PromotePage({ params }: { params: Promise<{ w: string }> }) {
  redirect(`/app/${(await params).w}/guests/overview`);
}
