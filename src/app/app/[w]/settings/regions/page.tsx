import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { WorkspacePageHeading } from "@/components/shell/workspace-page-heading";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { TrayButton } from "@/components/ui/tray";
import { RegionForm, RemoveRegionForm } from "@/features/discover/region-forms";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { loadCandidates } from "@/server/candidates/queries";
import { loadRegions } from "@/server/places/regions";

export const metadata: Metadata = { title: "Regions" };

const link = "font-semibold text-action-emphasis underline underline-offset-4";

/**
 * The couple's regions (ADR-043 amendment 2): names for groups of places, chosen by hand on
 * each venue or vendor. Nothing assigns them automatically.
 */
export default async function RegionsPage({ params }: { params: Promise<{ w: string }> }) {
  const access = await requireWorkspace((await params).w);
  const wid = access.wedding.id;
  const base = `/app/${wid}`;
  const canManage = hasCapability(access, "vendors.manage");
  const [regions, candidates] = await Promise.all([loadRegions(wid), loadCandidates(wid)]);
  const inUse = new Map<string, number>();
  for (const c of candidates) {
    const id = c.place.regionId;
    if (id) inUse.set(id, (inUse.get(id) ?? 0) + 1);
  }

  return (
    <div className="max-w-3xl space-y-6">
      <WorkspacePageHeading
        title="Regions"
        description="Your own names for groups of places, such as “Wine country” or “Up the coast”. Choose one on each venue or vendor; a place's city and state stay separate."
        actions={
          canManage && (
            <TrayButton label="Add a region" title="Add a region">
              <RegionForm workspaceId={wid} regionId={randomUUID()} />
            </TrayButton>
          )
        }
      />
      {regions.length === 0 ? (
        <Card className="space-y-2">
          <p className="text-body-md">
            No regions yet.{" "}
            {canManage
              ? "Add one here, or create one while editing a venue or vendor."
              : "The owner or a planner can add them."}
          </p>
        </Card>
      ) : (
        <ul
          className="divide-y divide-border-hairline rounded-card border border-border-hairline bg-surface"
          data-testid="regions"
        >
          {regions.map((r) => {
            const count = inUse.get(r.id) ?? 0;
            return (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="font-semibold wrap-anywhere">{r.name}</span>
                  {count > 0 && <Badge tone="info">{count} saved</Badge>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {count > 0 && (
                    <Link
                      href={`${base}/discover?region=${encodeURIComponent(r.id)}`}
                      className={link}
                    >
                      See them<span className="sr-only"> in {r.name}</span>
                    </Link>
                  )}
                  {canManage && (
                    <>
                      <TrayButton
                        label={
                          <>
                            Rename<span className="sr-only"> {r.name}</span>
                          </>
                        }
                        variant="outline"
                        size="sm"
                        title={`Rename ${r.name}`}
                      >
                        <RegionForm
                          workspaceId={wid}
                          regionId={r.id}
                          region={{ name: r.name, version: r.version }}
                        />
                      </TrayButton>
                      <TrayButton
                        label={
                          <>
                            Remove<span className="sr-only"> {r.name}</span>
                          </>
                        }
                        variant="quiet"
                        size="sm"
                        title={`Remove ${r.name}?`}
                      >
                        <RemoveRegionForm
                          workspaceId={wid}
                          regionId={r.id}
                          version={r.version}
                          name={r.name}
                          inUse={count}
                        />
                      </TrayButton>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
