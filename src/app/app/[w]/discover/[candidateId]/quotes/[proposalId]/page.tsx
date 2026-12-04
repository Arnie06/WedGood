import { notFound, redirect } from "next/navigation";
import { quoteHref } from "@/features/quotes/quote-list";
import { requireWorkspace } from "@/server/auth/workspace-guard";
import { loadProposal } from "@/server/proposals/queries";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A quote now opens on the Quotes tab of its venue or vendor page; old links land there. The quote
 * must belong to this venue in this wedding, so a mismatched link is still not found.
 */
export default async function QuoteRedirect({
  params,
}: {
  params: Promise<{ w: string; candidateId: string; proposalId: string }>;
}) {
  const { w, candidateId, proposalId } = await params;
  const access = await requireWorkspace(w);
  if (!UUID.test(candidateId) || !UUID.test(proposalId)) notFound();
  const quote = await loadProposal(access.wedding.id, candidateId, proposalId);
  if (!quote) notFound();
  redirect(quoteHref(`/app/${access.wedding.id}`, candidateId, quote.id));
}
