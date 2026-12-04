import type { Metadata } from "next";
import { PhaseOverview } from "@/features/workspace/phase-overview";

export const metadata: Metadata = { title: "Money" };

export default async function MoneyPage({ params }: { params: Promise<{ w: string }> }) {
  return <PhaseOverview phase="money" workspaceId={(await params).w} />;
}
