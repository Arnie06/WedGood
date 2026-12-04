import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EventAgenda } from "@/features/timeline/event-agenda";
import { requireWorkspace } from "@/server/auth/workspace-guard";

export const metadata: Metadata = { title: "Wedding-day agenda" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AgendaPage({
  params,
}: {
  params: Promise<{ w: string; eventId: string }>;
}) {
  const { w, eventId } = await params;
  const access = await requireWorkspace(w);
  if (!UUID.test(eventId)) notFound();
  return <EventAgenda access={access} eventId={eventId} variant="page" />;
}
