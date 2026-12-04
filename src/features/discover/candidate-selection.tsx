"use client";

import Link from "next/link";
import {
  createContext,
  use,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Columns3, X } from "lucide-react";
import { buttonClasses } from "@/components/ui/button";
import { BULK_MAX, type BulkItem } from "@/domain/candidates/bulk";
import type { CandidateKind } from "@/domain/candidates/categories";
import {
  SIDE_BY_SIDE_MAX,
  SIDE_BY_SIDE_MIN,
  sideBySideQuery,
} from "@/domain/candidates/side-by-side";
import { cn } from "@/lib/cn";
import { BulkActions } from "./bulk-actions";

/*
 * One selection for the Venues and Vendors lists, used two ways: compare 2 to 4 side by side,
 * or change many at once (ADR-039, ADR-040). Picks live in this tab's session storage, so a
 * filter, a view switch or a trip to the comparison keeps them. Without storage (private mode,
 * blocked site data) they last until the page reloads.
 */

const listeners = new Set<() => void>();
const memory = new Map<string, string>();

function readRaw(key: string): string {
  const cached = memory.get(key);
  if (cached !== undefined) return cached;
  let raw = "[]";
  try {
    raw = window.sessionStorage.getItem(key) ?? "[]";
  } catch {
    // Storage unavailable: keep picks in memory only.
  }
  memory.set(key, raw);
  return raw;
}

function writeIds(key: string, ids: readonly string[]) {
  const raw = JSON.stringify(ids);
  memory.set(key, raw);
  try {
    window.sessionStorage.setItem(key, raw);
  } catch {
    // Storage unavailable: the memory copy above is enough for this page.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function parseIds(raw: string, known: ReadonlySet<string>): string[] {
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return [
      ...new Set(value.filter((v): v is string => typeof v === "string" && known.has(v))),
    ].slice(0, BULK_MAX);
  } catch {
    return [];
  }
}

/** What the selection needs per record: the bulk rules' facts plus its version. */
export type SelectableCandidate = BulkItem & { version: number };

type Selection = {
  ids: readonly string[];
  toggle: (id: string, on: boolean) => void;
  setMany: (ids: readonly string[], on: boolean) => void;
  clear: () => void;
};

const SelectionContext = createContext<Selection | null>(null);

function useSelection(): Selection {
  const value = use(SelectionContext);
  if (!value) throw new Error("Selection checkboxes need a SelectionProvider");
  return value;
}

export function SelectionProvider({
  storageKey,
  options,
  initial,
  children,
}: {
  storageKey: string;
  /** Every saved venue (or vendor), not only the filtered ones, so a hidden pick keeps its name. */
  options: readonly SelectableCandidate[];
  /** Picks from the URL (`?picked=`), used when returning from a comparison link. */
  initial: readonly string[];
  children: ReactNode;
}) {
  const known = useMemo(() => new Set(options.map((o) => o.id)), [options]);
  const raw = useSyncExternalStore(
    subscribe,
    () => readRaw(storageKey),
    () => JSON.stringify(initial),
  );
  // Picks that no longer exist (removed elsewhere, or by a bulk Remove) simply drop out.
  const ids = useMemo(() => parseIds(raw, known), [raw, known]);
  const initialKey = initial.join(",");

  // A `?picked=` link replaces whatever this tab had picked before.
  useEffect(() => {
    if (initialKey) writeIds(storageKey, initialKey.split(","));
  }, [storageKey, initialKey]);

  const selection = useMemo<Selection>(
    () => ({
      ids,
      toggle: (id, on) => {
        const without = ids.filter((x) => x !== id);
        writeIds(storageKey, on ? [...without, id] : without);
      },
      setMany: (many, on) => {
        const set = new Set(many);
        const without = ids.filter((x) => !set.has(x));
        writeIds(storageKey, on ? [...without, ...many] : without);
      },
      clear: () => writeIds(storageKey, []),
    }),
    [ids, storageKey],
  );

  return <SelectionContext value={selection}>{children}</SelectionContext>;
}

/** The tick box on one row or card. Its label names the record, so it is never anonymous. */
export function SelectCheckbox({
  id,
  name,
  variant = "inline",
}: {
  id: string;
  name: string;
  /** "overlay" sits on a card photo; "inline" sits in a row or table cell. */
  variant?: "inline" | "overlay";
}) {
  const { ids, toggle } = useSelection();
  return (
    <label
      className={cn(
        "relative z-10 inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-control",
        variant === "overlay" && "bg-surface/90 px-3 text-label-md font-semibold shadow-ambient-sm",
      )}
      data-testid="select-checkbox"
    >
      <input
        type="checkbox"
        checked={ids.includes(id)}
        onChange={(event) => toggle(id, event.currentTarget.checked)}
        className="size-5 cursor-pointer accent-action-secondary"
      />
      <span className={variant === "overlay" ? undefined : "sr-only"}>
        {variant === "overlay" ? "Select" : `Select ${name}`}
        {variant === "overlay" && <span className="sr-only"> {name}</span>}
      </span>
    </label>
  );
}

/** "Select all shown": ticks (or clears) every row the current filters show. Mixed when some are. */
export function SelectAllCheckbox({
  shownIds,
  label = "Select all",
  compact = false,
}: {
  shownIds: readonly string[];
  label?: string;
  /** Visually hide the words (table header cell). */
  compact?: boolean;
}) {
  const { ids, setMany } = useSelection();
  const ref = useRef<HTMLInputElement>(null);
  const picked = shownIds.filter((id) => ids.includes(id)).length;
  const all = shownIds.length > 0 && picked === shownIds.length;
  const some = picked > 0 && !all;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some;
  }, [some]);
  return (
    <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-2 text-label-lg font-semibold text-ink">
      <input
        ref={ref}
        type="checkbox"
        checked={all}
        onChange={() => setMany(shownIds, !all)}
        className="size-5 cursor-pointer accent-action-secondary"
        data-testid="select-all"
      />
      <span className={compact ? "sr-only" : undefined}>
        {label}
        <span className="sr-only"> shown ({shownIds.length})</span>
      </span>
    </label>
  );
}

/**
 * The bar pinned to the bottom of the list. Compare is grey until 2 to 4 are picked; people who
 * can manage vendors also get Stage, Type, Favorite and Remove for everything picked.
 */
export function SelectionBar({
  options,
  shownIds,
  comparePath,
  kind,
  workspaceId,
  canManage,
  venueCategories,
}: {
  options: readonly SelectableCandidate[];
  shownIds: readonly string[];
  comparePath: string;
  kind: CandidateKind;
  workspaceId: string;
  canManage: boolean;
  /** Existing venue types, offered as suggestions when setting one. */
  venueCategories: readonly string[];
}) {
  const { ids, clear } = useSelection();
  const byId = new Map(options.map((o) => [o.id, o]));
  const picked = ids.flatMap((id) => byId.get(id) ?? []);
  const hidden = picked.filter((p) => !shownIds.includes(p.id)).length;
  const canCompare = ids.length >= SIDE_BY_SIDE_MIN && ids.length <= SIDE_BY_SIDE_MAX;
  const n = (count: number) => `${count} ${kind}${count === 1 ? "" : "s"}`;
  const status =
    ids.length === 0
      ? null
      : `${n(ids.length)} selected${hidden > 0 ? ` (${hidden} hidden by your filters)` : ""}.`;
  const hint =
    options.length < SIDE_BY_SIDE_MIN
      ? `Save another ${kind} to compare them side by side.`
      : ids.length === 0
        ? `Tick ${kind}s to compare ${SIDE_BY_SIDE_MIN} to ${SIDE_BY_SIDE_MAX} side by side${canManage ? " or change several at once" : ""}.`
        : ids.length < SIDE_BY_SIDE_MIN
          ? `Pick one more to compare.`
          : ids.length > SIDE_BY_SIDE_MAX
            ? `Compare works with ${SIDE_BY_SIDE_MIN} to ${SIDE_BY_SIDE_MAX}.`
            : null;

  return (
    <div
      role="region"
      aria-label={`Selected ${kind}s`}
      data-testid="selection-bar"
      className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 rounded-card border border-border-hairline bg-surface p-3 shadow-ambient-sm sm:p-4 lg:bottom-4 [[data-fab]_&]:mr-[4.5rem] lg:[[data-fab]_&]:mr-16"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-52" aria-live="polite">
          {status && <p className="text-body-md font-semibold text-ink">{status}</p>}
          {picked.length > 0 && picked.length <= SIDE_BY_SIDE_MAX && (
            <p className="hidden truncate text-body-sm text-ink-muted sm:block">
              {picked.map((p) => p.name).join(" · ")}
            </p>
          )}
          {hint && (
            <p id="selection-hint" className="text-body-sm text-ink-muted">
              {hint}
            </p>
          )}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {canManage && picked.length > 0 && (
            <BulkActions
              kind={kind}
              workspaceId={workspaceId}
              items={picked}
              venueCategories={venueCategories}
            />
          )}
          {picked.length > 0 && (
            <button
              type="button"
              onClick={clear}
              className={buttonClasses({ variant: "quiet", size: "sm", className: "gap-1" })}
            >
              <X aria-hidden="true" className="size-4" />
              <span className="sr-only sm:not-sr-only">Clear</span>
            </button>
          )}
          {canCompare ? (
            <Link
              href={`${comparePath}?${sideBySideQuery(ids)}`}
              className={buttonClasses({ variant: "primary", size: "sm" })}
              data-testid="compare-button"
            >
              <Columns3 aria-hidden="true" className="size-4" />
              Compare {ids.length}
            </Link>
          ) : (
            <button
              type="button"
              disabled
              aria-describedby={hint ? "selection-hint" : undefined}
              data-testid="compare-button"
              // Grey, not faded blush, so "not ready yet" reads at a glance.
              className="inline-flex min-h-11 cursor-not-allowed items-center justify-center gap-2 rounded-control border border-border-hairline bg-surface-sunken px-4 py-2 font-sans text-label-lg font-semibold tracking-[0.02em] text-ink-muted select-none"
            >
              <Columns3 aria-hidden="true" className="size-4" />
              Compare
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
