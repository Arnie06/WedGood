import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { WorkspacePageHeading } from "@/components/shell/workspace-page-heading";
import { Card } from "@/components/ui/card";
import { Clock, FileText, UserRound } from "lucide-react";
import { CollectionView, IconTile } from "@/components/ui/collection-view";
import { ViewToggle } from "@/components/ui/view-toggle";
import { presetDef } from "@/domain/packages/catalog";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { loadPackages, packageFreshness } from "@/server/packages/queries";
import { pageView } from "@/server/display/view";

export const metadata: Metadata = { title: "Packages" };

const link = "font-semibold text-action-emphasis underline underline-offset-4";

export default async function PackagesPage({
  params,
  searchParams,
}: {
  params: Promise<{ w: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const access = await requireWorkspace((await params).w);
  const query = await searchParams;
  const view = await pageView(access.wedding.id, query, "list");
  const base = `/app/${access.wedding.id}`;
  const allowed = hasCapability(access, "exports.create");
  const packages = allowed ? await loadPackages(access.wedding.id) : [];
  const freshness = allowed ? await packageFreshness(access.wedding.id, packages) : new Map();
  const when = (iso: string) =>
    new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "UTC",
    }).format(new Date(iso));

  return (
    <div className="space-y-6">
      <WorkspacePageHeading
        title="Packages"
        description="Dated PDF and CSV copies of your plan for family, vendors and planners."
        actions={
          allowed && <ButtonLink href={`${base}/plan/packages/new`}>Create a package</ButtonLink>
        }
      />
      {!allowed ? (
        <Card>
          <p className="text-body-md">Only the workspace owner or a partner can see packages.</p>
        </Card>
      ) : (
        <>
          {packages.length === 0 ? (
            <Card>
              <p className="text-body-md text-ink-muted">
                No packages yet. Create one to hand a caterer their headcount, or keep a dated copy
                of your budget.
              </p>
            </Card>
          ) : (
            <>
              <div className="flex justify-end">
                <ViewToggle
                  label="Packages view"
                  path={`${base}/plan/packages`}
                  query={query}
                  view={view}
                />
              </div>
              <CollectionView
                view={view}
                label="Packages"
                titleLabel="Package"
                testId="packages-collection"
                sorting={{ path: `${base}/plan/packages`, query }}
                columns={[
                  { key: "kind", label: "Kind" },
                  { key: "recipient", label: "For" },
                  { key: "made", label: "Made" },
                  { key: "revision", label: "Plan revision", numeric: true },
                ]}
                items={packages.map((p) => {
                  const state = freshness.get(p.id) ?? "unknown";
                  return {
                    key: p.id,
                    title: p.title,
                    href: `${base}/plan/packages/${p.id}`,
                    visual: <IconTile icon={FileText} />,
                    status: [
                      state === "current"
                        ? { tone: "confirmed" as const, label: "Matches your plan" }
                        : state === "stale"
                          ? { tone: "pending" as const, label: "Plan has changed" }
                          : { tone: "neutral" as const, label: "Not checked" },
                    ],
                    fields: [
                      { key: "kind", value: presetDef(p.preset).label, labelled: false },
                      { key: "recipient", icon: UserRound, value: p.recipient ?? null },
                      {
                        key: "made",
                        icon: Clock,
                        value: `${when(p.createdAt)} UTC`,
                        sort: p.createdAt,
                      },
                      { key: "revision", value: p.revision },
                    ],
                    actions: p.artifacts.map((a) => (
                      <a
                        key={a.format}
                        href={`${base}/plan/packages/${p.id}/download?format=${a.format}`}
                        className={`${link} inline-flex min-h-11 items-center px-1`}
                      >
                        Download {a.format.toUpperCase()}
                        <span className="sr-only"> of {p.title}</span>
                      </a>
                    )),
                  };
                })}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
