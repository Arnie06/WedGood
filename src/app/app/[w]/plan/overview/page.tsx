import type { Metadata } from "next";
import { PhaseOverview } from "@/features/workspace/phase-overview";

export const metadata: Metadata = { title: "Plan" };

export default async function PlanPage({ params }: { params: Promise<{ w: string }> }) {
  return <PhaseOverview phase="plan" workspaceId={(await params).w} />;
}
