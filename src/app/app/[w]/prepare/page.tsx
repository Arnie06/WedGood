import { redirect } from "next/navigation";

/** Prepare became Vendors (ADR-042). Keeps ?weights=1, which opens the scoring weights. */
export default async function PreparePage({
  params,
  searchParams,
}: {
  params: Promise<{ w: string }>;
  searchParams: Promise<{ weights?: string | string[] }>;
}) {
  const { weights } = await searchParams;
  redirect(`/app/${(await params).w}/vendors${weights === "1" ? "?weights=1" : ""}`);
}
