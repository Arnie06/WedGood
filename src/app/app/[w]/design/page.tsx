import type { Metadata } from "next";
import Link from "next/link";
import { WorkspacePageHeading } from "@/components/shell/workspace-page-heading";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { CollectionPhoto } from "@/components/ui/collection-photo";
import { Palette } from "lucide-react";
import { CollectionView, IconTile } from "@/components/ui/collection-view";
import { ViewToggle } from "@/components/ui/view-toggle";
import { isListView } from "@/domain/display/view";
import { SelectField } from "@/components/ui/select-field";
import { TrayButton } from "@/components/ui/tray";
import { categoryOptions } from "@/domain/collections/categories";
import { NewBoardForm } from "@/features/design/design-forms";
import { Swatches } from "@/features/design/swatches";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { loadBoards } from "@/server/design/queries";
import { unscannedDownloadsAllowed } from "@/server/supabase/admin";
import { pageView } from "@/server/display/view";

export const metadata: Metadata = { title: "Mood boards" };

export default async function DesignIndexPage({
  params,
  searchParams,
}: {
  params: Promise<{ w: string }>;
  searchParams: Promise<{ category?: string; layout?: string }>;
}) {
  const access = await requireWorkspace((await params).w);
  const wid = access.wedding.id;
  const base = `/app/${wid}/design`;
  const canEdit = hasCapability(access, "plan.edit");
  const [boards, query] = await Promise.all([loadBoards(wid), searchParams]);
  const categories = categoryOptions(boards.map((board) => board.category));
  const selected = categories.find(({ key }) => key === query.category)?.key;
  const shown = selected ? boards.filter((b) => b.category?.toLowerCase() === selected) : boards;
  const previews = unscannedDownloadsAllowed();
  const view = await pageView(wid, query, "grid");

  return (
    <div className={view === "table" ? "space-y-6" : "max-w-5xl space-y-6"}>
      <WorkspacePageHeading
        title="Mood boards"
        description="Save photos, links, notes and palettes as your wedding style takes shape."
        actions={
          canEdit && (
            <TrayButton label="New board" title="New board">
              <NewBoardForm workspaceId={wid} categories={categories.map(({ label }) => label)} />
            </TrayButton>
          )
        }
      />

      {categories.length > 0 && (
        <form
          action={base}
          method="get"
          className="flex flex-wrap items-end gap-3"
          aria-label="Filter mood boards"
        >
          <div className="min-w-0 max-w-64 flex-1 basis-40">
            <SelectField label="Category" name="category" defaultValue={selected ?? ""}>
              <option value="">All categories</option>
              {categories.map(({ key, label }) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </SelectField>
          </div>
          {isListView(query.layout) && <input type="hidden" name="layout" value={query.layout} />}
          <button type="submit" className={buttonClasses({ variant: "outline" })}>
            Apply
          </button>
        </form>
      )}
      {boards.length > 0 && (
        <div className="flex justify-end">
          <ViewToggle label="Mood boards view" path={base} query={query} view={view} />
        </div>
      )}

      {boards.length === 0 ? (
        <Card className="space-y-2">
          <CardTitle>No boards yet</CardTitle>
          <p className="text-body-md text-ink-muted">
            {canEdit
              ? "Start with a board for the ceremony, attire or the overall feel."
              : "Ask someone who can edit the plan to add a board."}
          </p>
        </Card>
      ) : view !== "grid" ? (
        <CollectionView
          view={view}
          label="Mood boards"
          titleLabel="Board"
          testId="boards-collection"
          sorting={{ path: base, query }}
          columns={[
            { key: "category", label: "Category" },
            { key: "palette", label: "Palette", sortable: false },
            { key: "items", label: "Items", numeric: true },
          ]}
          items={shown.map((b) => ({
            key: b.id,
            title: b.title,
            href: `${base}/${b.id}`,
            visual: <IconTile icon={Palette} />,
            subtitle: b.description ? <span className="line-clamp-2">{b.description}</span> : null,
            fields: [
              { key: "category", value: b.category ?? null },
              {
                key: "palette",
                value: b.palette.length > 0 ? <Swatches colors={b.palette} size="sm" /> : null,
                labelled: false,
              },
              {
                key: "items",
                sort: b.itemCount,
                value: `${b.itemCount} ${b.itemCount === 1 ? "item" : "items"}`,
                labelled: false,
              },
            ],
          }))}
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((b) => (
            <li
              key={b.id}
              className="relative min-w-0 overflow-hidden rounded-card border border-border-hairline bg-surface"
            >
              <CollectionPhoto
                src={
                  previews && b.previewItemId
                    ? `${base}/${b.id}/image/${b.previewItemId}`
                    : undefined
                }
                className="aspect-[16/9]"
              />
              <div className="space-y-2 p-4 wrap-anywhere">
                {b.category && <Badge tone="neutral">{b.category}</Badge>}
                <CardTitle>
                  <Link
                    href={`${base}/${b.id}`}
                    className="underline-offset-4 hover:underline after:absolute after:inset-0"
                  >
                    {b.title}
                  </Link>
                </CardTitle>
                {b.description && (
                  <p className="line-clamp-2 text-body-sm text-ink-muted">{b.description}</p>
                )}
                <Swatches colors={b.palette} size="sm" />
                <p className="text-body-sm text-ink-muted">
                  {b.itemCount} {b.itemCount === 1 ? "item" : "items"}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
