import type { Metadata } from "next";
import { PhaseOverview } from "@/features/workspace/phase-overview";

export const metadata: Metadata = { title: "Vendors" };

export default async function VendorsPage({
  params,
  searchParams,
}: {
  params: Promise<{ w: string }>;
  searchParams: Promise<{ weights?: string | string[] }>;
}) {
  const { weights } = await searchParams;
  return (
    <PhaseOverview phase="vendors" workspaceId={(await params).w} openWeights={weights === "1"} />
  );
}
