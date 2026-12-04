import type { Metadata } from "next";
import Link from "next/link";
import { WorkspacePageHeading } from "@/components/shell/workspace-page-heading";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FileText, Scale, Users } from "lucide-react";
import { CollectionView, IconTile } from "@/components/ui/collection-view";
import { ViewToggle } from "@/components/ui/view-toggle";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { loadComparisons } from "@/server/comparisons/queries";
import { pageView } from "@/server/display/view";

export const metadata: Metadata = { title: "Compare quotes" };

const link = "font-semibold text-action-emphasis underline underline-offset-4";

export default async function ComparePage({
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
  const canManage = hasCapability(access, "vendors.manage");
  const comparisons = await loadComparisons(access.wedding.id);
  return (
    <div className="space-y-6">
      <WorkspacePageHeading
        title="Compare quotes"
        description="Compare two to four quotes using the same guest count."
        actions={
          canManage && <ButtonLink href={`${base}/discover/compare/new`}>New comparison</ButtonLink>
        }
      />
      {comparisons.length === 0 ? (
        <Card>
          <p className="text-body-md text-ink-muted">
            No comparisons yet. Add quotes to at least two venues or vendors first, then compare
            them here.{" "}
            <Link href={`${base}/discover`} className={link}>
              Go to venues &amp; vendors
            </Link>
          </p>
        </Card>
      ) : (
        <>
          <div className="flex justify-end">
            <ViewToggle
              label="Comparisons view"
              path={`${base}/discover/compare`}
              query={query}
              view={view}
            />
          </div>
          <CollectionView
            view={view}
            label="Comparisons"
            titleLabel="Comparison"
            testId="comparisons-collection"
            sorting={{ path: `${base}/discover/compare`, query }}
            columns={[
              { key: "quotes", label: "Quotes", numeric: true },
              { key: "guests", label: "Priced for", numeric: true },
            ]}
            items={comparisons.map((c) => ({
              key: c.id,
              title: c.title,
              href: `${base}/discover/compare/${c.id}`,
              visual: <IconTile icon={Scale} />,
              status: c.decided ? [{ tone: "confirmed" as const, label: "Decided" }] : [],
              fields: [
                {
                  key: "quotes",
                  icon: FileText,
                  value: `${c.optionCount} quotes`,
                  sort: c.optionCount,
                },
                { key: "guests", icon: Users, value: `${c.guestCount} guests`, sort: c.guestCount },
              ],
            }))}
          />
        </>
      )}
    </div>
  );
}
