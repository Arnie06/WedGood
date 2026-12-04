import { redirect } from "next/navigation";

/** Prospect, then Prepare, became Vendors (ADR-042). */
export default async function ProspectPage({ params }: { params: Promise<{ w: string }> }) {
  redirect(`/app/${(await params).w}/vendors`);
}
