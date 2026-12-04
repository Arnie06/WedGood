import type { Metadata } from "next";
import { PhaseOverview } from "@/features/workspace/phase-overview";

export const metadata: Metadata = { title: "Guests" };

export default async function GuestsOverviewPage({ params }: { params: Promise<{ w: string }> }) {
  return <PhaseOverview phase="guests" workspaceId={(await params).w} />;
}
