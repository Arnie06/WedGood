import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { TrayButton } from "@/components/ui/tray";
import { vendorLabel } from "@/domain/events/vendors";
import { stageLabel } from "@/domain/proposals/stages";
import { EventVendorsForm } from "@/features/events/vendor-links-form";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { loadEventVendorData } from "@/server/events/vendors";
import { loadEventLabels } from "@/server/timeline/queries";

export const metadata: Metadata = { title: "Event vendors" };

const link = "font-semibold text-action-emphasis underline underline-offset-4";

/** The event's Vendors tab: who works at it, and assigning saved vendors. */
export default async function EventVendorsPage({
  params,
}: {
  params: Promise<{ w: string; eventId: string }>;
}) {
  const { w, eventId } = await params;
  const access = await requireWorkspace(w);
  const wid = access.wedding.id;
  const base = `/app/${wid}`;
  const canManageVendors = hasCapability(access, "vendors.manage");
  const [labels, vendorData] = await Promise.all([loadEventLabels(wid), loadEventVendorData(wid)]);
  const label = labels.find((e) => e.id === eventId);
  if (!label) notFound();

  const vendorIds = vendorData.byEvent.get(eventId) ?? [];
  const atEvent = vendorData.vendors.filter((v) => vendorIds.includes(v.id));

  return (
    <Card as="section" aria-labelledby="vendors-heading" className="max-w-3xl space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <CardTitle id="vendors-heading">Vendors at this event</CardTitle>
        {canManageVendors && vendorData.vendors.length > 0 && (
          <TrayButton
            label={atEvent.length === 0 ? "Assign vendors" : "Change vendors"}
            variant={atEvent.length === 0 ? "primary" : "outline"}
            size="sm"
            title={`Who works at ${label.name}?`}
            description="Tick the vendors that serve this event. Nothing is sent to them and no booking changes."
          >
            <EventVendorsForm
              workspaceId={wid}
              subjectId={eventId}
              legend="Vendors"
              help="Vendors you've passed on aren't offered, but stay listed here until you remove them."
              options={vendorData.vendors.map((v) => ({
                id: v.id,
                label: vendorLabel(v),
                hint: `${v.categoryLabel}${v.archived ? "" : ` · ${stageLabel(v.stage)}`}`,
              }))}
              initial={vendorIds}
              empty="Save a vendor under Vendors first."
            />
          </TrayButton>
        )}
      </div>
      {atEvent.length === 0 ? (
        <div className="space-y-3">
          <p className="text-body-md text-ink-muted" data-testid="vendors-empty">
            No vendors assigned yet.
            {vendorData.vendors.some((v) => v.state === "current")
              ? ""
              : " Save a vendor under Vendors, then assign it here."}
          </p>
          {canManageVendors && (
            <ButtonLink href={`${base}/discover/vendors`} variant="quiet" size="sm">
              Find vendors
            </ButtonLink>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-border-hairline" data-testid="event-vendors">
          {atEvent.map((v) => (
            <li
              key={v.id}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 text-body-md break-words"
            >
              {v.archived ? (
                <span className="font-semibold">{vendorLabel(v)}</span>
              ) : (
                <Link href={`${base}/discover/${v.id}`} className={link}>
                  {vendorLabel(v)}
                </Link>
              )}
              <span className="text-body-sm text-ink-muted">
                {v.categoryLabel}
                {!v.archived && ` · ${stageLabel(v.stage)}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
