import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { WorkspacePageHeading } from "@/components/shell/workspace-page-heading";
import { Card } from "@/components/ui/card";
import { requireWorkspace } from "@/server/auth/workspace-guard";
import { workspaceNavigation } from "@/server/workspace/navigation";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({ params }: { params: Promise<{ w: string }> }) {
  const access = await requireWorkspace((await params).w);
  const items = workspaceNavigation(access).settings ?? [];
  return (
    <div className="space-y-6">
      <WorkspacePageHeading title="Settings" />
      {items.length ? (
        <ul aria-label="Settings tools" className="grid gap-3 sm:grid-cols-2">
          {items.map((item) => (
            <li key={item.path}>
              <Link
                href={`/app/${access.wedding.id}/${item.path}`}
                className="flex min-h-16 items-center justify-between gap-3 rounded-card border border-border-hairline bg-surface px-4 py-3 hover:bg-surface-sunken"
              >
                <span className="space-y-1">
                  <span className="block font-semibold text-action-emphasis">{item.label}</span>
                  <span className="block text-body-sm text-ink-muted">{item.description}</span>
                </span>
                <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-ink-muted" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Card>
          <p className="text-body-md text-ink-muted">No settings are available for your role.</p>
        </Card>
      )}
      <Link href="/app?all=1" className="tool-link gap-1 text-action-emphasis">
        All workspaces <ArrowUpRight aria-hidden="true" className="size-4" />
      </Link>
    </div>
  );
}
