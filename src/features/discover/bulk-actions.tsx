"use client";

import { useState } from "react";
import { Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MenuButton, type MenuEntry } from "@/components/ui/menu-button";
import { TrayButton } from "@/components/ui/tray";
import {
  describeBulkAction,
  parseBulkAction,
  planBulk,
  type BulkActionType,
} from "@/domain/candidates/bulk";
import { VENDOR_CATEGORIES, type CandidateKind } from "@/domain/candidates/categories";
import { MOVABLE_STAGES, stageLabel } from "@/domain/proposals/stages";
import { BulkConfirmForm } from "./bulk-edit-form";
import type { SelectableCandidate } from "./candidate-selection";

type Confirm = { type: BulkActionType; value: string; askValue: boolean; title: string };

/**
 * Bulk actions in the selection bar (ADR-040). Wider screens: Stage, Type, Favorite and Remove
 * as their own controls. Phones: one Actions menu. Choosing an action never saves: it opens a
 * tray that previews the change, and only that tray's confirm button saves.
 */
export function BulkActions({
  kind,
  workspaceId,
  items,
  venueCategories,
}: {
  kind: CandidateKind;
  workspaceId: string;
  items: readonly SelectableCandidate[];
  venueCategories: readonly string[];
}) {
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const n = (count: number) => `${count} ${kind}${count === 1 ? "" : "s"}`;
  const allFavorite = items.length > 0 && items.every((i) => i.isFavorite);
  const typeNoun = kind === "venue" ? "Type of venue" : "Type of vendor";

  /** Every change opens the preview tray; nothing is saved until the person confirms there. */
  function apply(type: BulkActionType, value: string) {
    const action = parseBulkAction(kind, type, value);
    if (!action) return;
    const plan = planBulk(kind, items, action);
    setConfirm({
      type,
      value,
      askValue: false,
      title:
        type === "remove"
          ? `Remove ${n(plan.change.length)}?`
          : `${describeBulkAction(kind, action)}: ${n(items.length)}`,
    });
  }

  const ask = (type: BulkActionType, value: string, title: string) =>
    setConfirm({ type, value, askValue: true, title });

  const stageEntries: MenuEntry[] = MOVABLE_STAGES.map((s) => ({
    key: s,
    label: stageLabel(s),
    note: items.every((i) => i.stage === s) ? "current" : undefined,
    onSelect: () => apply("stage", s),
  }));
  const typeEntries: MenuEntry[] =
    kind === "vendor"
      ? VENDOR_CATEGORIES.map((c) => ({
          key: c.value,
          label: c.label,
          note: items.every((i) => i.category === c.value) ? "current" : undefined,
          onSelect: () => apply("category", c.value),
        }))
      : [
          ...venueCategories.map((c) => ({
            key: `t-${c}`,
            label: c,
            note: items.every((i) => i.venueCategory === c) ? "current" : undefined,
            onSelect: () => apply("category", c),
          })),
          ...(venueCategories.length > 0 ? [{ key: "sep", separator: true as const }] : []),
          {
            key: "new",
            label: "New type…",
            onSelect: () => ask("category", "", `Set type for ${n(items.length)}`),
          },
          ...(items.some((i) => i.venueCategory !== null)
            ? [{ key: "clear", label: "Clear type", onSelect: () => apply("category", "") }]
            : []),
        ];

  const phoneEntries: MenuEntry[] = [
    {
      key: "stage",
      label: "Move to a stage…",
      onSelect: () => ask("stage", "contacted", `Move ${n(items.length)} to a stage`),
    },
    {
      key: "type",
      label: kind === "venue" ? "Set type of venue…" : "Change type of vendor…",
      onSelect: () =>
        ask(
          "category",
          kind === "vendor" ? (items[0]?.category ?? "photographer") : "",
          `${kind === "venue" ? "Set type for" : "Change type of"} ${n(items.length)}`,
        ),
    },
    {
      key: "favorite",
      label: allFavorite ? "Remove from favorites" : "Add to favorites",
      onSelect: () => apply("favorite", String(!allFavorite)),
    },
    { key: "sep", separator: true },
    {
      key: "remove",
      label: `Remove ${kind}s…`,
      tone: "danger",
      onSelect: () => apply("remove", ""),
    },
  ];

  return (
    <>
      <div className="flex items-center gap-2 md:hidden">
        <MenuButton
          label="Actions"
          ariaLabel={`Actions for ${n(items.length)}`}
          menuLabel={`Actions for ${n(items.length)}`}
          entries={phoneEntries}
          placement="above"
        />
      </div>
      <div
        role="group"
        aria-label={`Change ${n(items.length)}`}

        className="hidden items-center gap-2 md:flex"
      >
        <MenuButton
          label="Stage"
          ariaLabel={`Move ${n(items.length)} to a stage`}
          menuLabel="Stages"
          entries={stageEntries}
          placement="above"
        />
        <MenuButton
          label="Type"
          ariaLabel={`${typeNoun} for ${n(items.length)}`}
          menuLabel={kind === "venue" ? "Venue types" : "Vendor types"}
          entries={typeEntries}
          placement="above"
        />
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 px-3"
          aria-label={
            allFavorite
              ? `Remove ${n(items.length)} from favorites`
              : `Add ${n(items.length)} to favorites`
          }
          onClick={() => apply("favorite", String(!allFavorite))}
        >
          <Star aria-hidden="true" className={allFavorite ? "size-4 fill-current" : "size-4"} />
          {allFavorite ? "Unfavorite" : "Favorite"}
        </Button>
        <button
          type="button"
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-control border border-status-danger-fg bg-transparent px-3 py-2 font-sans text-label-lg font-semibold tracking-[0.02em] text-status-danger-fg transition-colors select-none enabled:hover:bg-status-danger-bg disabled:cursor-not-allowed disabled:opacity-55"
          aria-label={`Remove ${n(items.length)}`}
          onClick={() => apply("remove", "")}
        >
          <Trash2 aria-hidden="true" className="size-4" />
          Remove
        </button>
      </div>
      <TrayButton
        trigger={() => null}
        title={confirm?.title ?? ""}
        description={
          confirm?.type === "remove"
            ? "Check the list below. Booked ones stay."
            : "Check what will change before saving."
        }
        isOpen={confirm !== null}
        onClosed={() => setConfirm(null)}
      >
        {confirm && (
          <BulkConfirmForm
            kind={kind}
            workspaceId={workspaceId}
            items={items}
            type={confirm.type}
            initialValue={confirm.value}
            askValue={confirm.askValue}
            venueCategories={venueCategories}
          />
        )}
      </TrayButton>
    </>
  );
}
