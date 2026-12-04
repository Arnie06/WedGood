import type { Metadata } from "next";
import { PhaseOverview } from "@/features/workspace/phase-overview";

export const metadata: Metadata = { title: "Share" };

export default async function SharePage({ params }: { params: Promise<{ w: string }> }) {
  return <PhaseOverview phase="share" workspaceId={(await params).w} />;
}
