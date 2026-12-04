import type { Metadata } from "next";
import { LayoutGrid, List, Sparkles, Table } from "lucide-react";
import { WorkspacePageHeading } from "@/components/shell/workspace-page-heading";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { AppearanceChoice } from "@/components/theme/appearance-choice";
import { VIEW_DEFAULTS, VIEW_DEFAULT_LABELS, type ViewDefault } from "@/domain/display/view";
import { requireWorkspace } from "@/server/auth/workspace-guard";
import { setDefaultView } from "@/server/display/actions";
import { readDefaultView } from "@/server/display/view";

export const metadata: Metadata = { title: "Display" };

const ICONS: Record<ViewDefault, typeof List> = {
  auto: Sparkles,
  table: Table,
  list: List,
  grid: LayoutGrid,
};

const HINTS: Record<ViewDefault, string> = {
  auto: "Cards for events and boards, rows for guests and tasks.",
  table: "Rows and columns, best for comparing many records on a large screen.",
  list: "One record per row with its key facts.",
  grid: "A card for each record.",
};

const choice =
  "flex min-h-12 cursor-pointer items-start gap-3 rounded-control border border-border-control bg-surface px-4 py-3 text-body-md text-ink has-[:checked]:border-action-secondary has-[:checked]:bg-action-secondary-subtle";

/**
 * Display preferences for this person in this browser. Nothing here changes what anyone else sees,
 * so every member can use it, whatever their role.
 */
export default async function DisplaySettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ w: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const access = await requireWorkspace((await params).w);
  const wid = access.wedding.id;
  const [current, query] = await Promise.all([readDefaultView(wid), searchParams]);

  return (
    <div className="max-w-3xl space-y-6">
      <WorkspacePageHeading
        title="Display"
        description="How the app looks to you. These choices are kept in this browser and change nothing for anyone else."
      />

      <Card as="section" aria-labelledby="appearance-heading" className="space-y-4">
        <div className="space-y-1">
          <CardTitle id="appearance-heading">Appearance</CardTitle>
          <p className="text-body-md text-ink-muted">
            Light or dark, for every wedding in this browser. The moon and sun button at the top of
            each page switches quickly. Guest pages use the look you choose on the Website page.
          </p>
        </div>
        <AppearanceChoice />
      </Card>

      <Card as="section" aria-labelledby="default-view-heading" className="space-y-4">
        <div className="space-y-1">
          <CardTitle id="default-view-heading">Default view</CardTitle>
          <p className="text-body-md text-ink-muted">
            Pages that list things (events, guests, seating, invitations and more) open in this
            view. You can still switch between Table, List and Grid on any page.
          </p>
        </div>
        <form action={setDefaultView} className="space-y-4">
          <input type="hidden" name="workspaceId" value={wid} />
          <fieldset className="space-y-2">
            <legend className="sr-only">Default view</legend>
            {VIEW_DEFAULTS.map((v) => {
              const Icon = ICONS[v];
              return (
                <label key={v} className={choice}>
                  <input
                    type="radio"
                    name="view"
                    value={v}
                    defaultChecked={v === current}
                    aria-describedby={`view-hint-${v}`}
                    className="mt-0.5 size-5 shrink-0 accent-action-secondary"
                  />
                  <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-ink-muted" />
                  <span className="min-w-0 space-y-0.5">
                    <span className="block font-semibold">{VIEW_DEFAULT_LABELS[v]}</span>
                    <span id={`view-hint-${v}`} className="block text-body-sm text-ink-muted">
                      {HINTS[v]}
                    </span>
                  </span>
                </label>
              );
            })}
          </fieldset>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit">Save default view</Button>
            <p role="status" className="text-body-md text-ink-muted">
              {query.saved === "view"
                ? `Saved. Lists now open as: ${VIEW_DEFAULT_LABELS[current]}.`
                : ""}
            </p>
          </div>
        </form>
      </Card>
    </div>
  );
}
