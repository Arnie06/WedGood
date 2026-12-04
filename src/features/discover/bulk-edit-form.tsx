"use client";

import { useId, useState } from "react";
import { CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { useTrayActionState, useTrayClose } from "@/components/ui/tray";
import {
  describeBulkAction,
  parseBulkAction,
  planBulk,
  type BulkActionType,
  type BulkItem,
} from "@/domain/candidates/bulk";
import { VENDOR_CATEGORIES, type CandidateKind } from "@/domain/candidates/categories";
import { MOVABLE_STAGES, stageLabel } from "@/domain/proposals/stages";
import { bulkUpdateCandidates, type BulkActionState } from "@/server/candidates/bulk";

const idle: BulkActionState = { status: "idle" };
const PREVIEW_NAMES = 6;

/**
 * Confirms one bulk change: shows what it will change, what already matches and what is skipped
 * (the same rules as the database, `planBulk`), then saves. Used for Remove, for changes where
 * something will be skipped, and when the value still needs choosing (a new venue type, or a
 * stage or type picked from the phone menu).
 */
export function BulkConfirmForm({
  kind,
  workspaceId,
  items,
  type,
  initialValue,
  askValue,
  venueCategories,
}: {
  kind: CandidateKind;
  workspaceId: string;
  items: readonly (BulkItem & { version: number })[];
  type: BulkActionType;
  initialValue: string;
  /** Show a field to choose the value (stage, type) instead of taking `initialValue` as given. */
  askValue: boolean;
  venueCategories: readonly string[];
}) {
  const [state, formAction, pending] = useTrayActionState(bulkUpdateCandidates, idle);
  const close = useTrayClose();
  const [value, setValue] = useState(initialValue);
  const listId = useId();

  const action = parseBulkAction(kind, type, value);
  const plan = action ? planBulk(kind, items, action) : null;
  const changing = plan?.change.length ?? 0;
  const names = (list: readonly BulkItem[]) =>
    list.length <= PREVIEW_NAMES
      ? list.map((i) => i.name).join(", ")
      : `${list
          .slice(0, PREVIEW_NAMES)
          .map((i) => i.name)
          .join(", ")} and ${list.length - PREVIEW_NAMES} more`;

  return (
    <form action={formAction} className="space-y-5">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="action" value={type} />
      <input type="hidden" name="value" value={value} />
      <input
        type="hidden"
        name="items"
        value={JSON.stringify(items.map((i) => ({ id: i.id, version: i.version })))}
      />

      {askValue && type === "stage" && (
        <SelectField
          label="New stage"
          value={value}
          onChange={(e) => setValue(e.currentTarget.value)}
          hint="Booked and cancelled come from the booking, so they're never changed here."
        >
          {MOVABLE_STAGES.map((s) => (
            <option key={s} value={s}>
              {stageLabel(s)}
            </option>
          ))}
        </SelectField>
      )}
      {askValue && type === "category" && kind === "vendor" && (
        <SelectField
          label="New vendor type"
          value={value}
          onChange={(e) => setValue(e.currentTarget.value)}
        >
          {VENDOR_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </SelectField>
      )}
      {askValue && type === "category" && kind === "venue" && (
        <>
          <TextField
            label="New venue type"
            hint="Pick one you've used or type a new one. Leave blank to clear it."
            value={value}
            maxLength={60}
            list={listId}
            autoComplete="off"
            onChange={(e) => setValue(e.currentTarget.value)}
            error={action ? undefined : "Use 60 characters or fewer."}
          />
          <datalist id={listId}>
            {venueCategories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </>
      )}

      {plan && (
        <section
          aria-label="What will happen"
          aria-live="polite"
          className="space-y-2 rounded-card border border-border-hairline bg-surface-sunken p-4 text-body-sm"
          data-testid="bulk-preview"
        >
          <p className="text-body-md font-semibold text-ink">
            {changing === 0
              ? "Nothing to change."
              : `${changing} will change${type === "remove" ? " and leave your list" : ""}.`}
          </p>
          {plan.change.length > 0 && <p className="text-ink-muted">{names(plan.change)}</p>}
          {plan.unchanged.length > 0 && (
            <p className="text-ink-muted">
              <span className="font-semibold text-ink">Already set:</span> {names(plan.unchanged)}
            </p>
          )}
          {plan.skipped.length > 0 && (
            <ul className="space-y-1">
              {plan.skipped.map(({ item, reason }) => (
                <li key={item.id} className="flex gap-1.5 text-status-pending-fg">
                  <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  <span>
                    <span className="font-semibold">{item.name} skipped.</span> {reason}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {type === "remove" && changing > 0 && (
            <p className="text-ink-muted">
              Their quotes, notes and history are kept, but they no longer appear on your lists.
            </p>
          )}
        </section>
      )}

      {state.status === "error" && (
        <p role="alert" className="rounded-control bg-danger-bg p-3 text-body-sm text-on-danger-bg">
          {state.message}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" variant="quiet" onClick={close}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant={type === "remove" ? "emphasis" : "secondary"}
          disabled={!action || changing === 0 || pending}
        >
          {pending
            ? "Saving…"
            : action
              ? `${describeBulkAction(kind, action)} (${changing})`
              : "Choose a value"}
        </Button>
      </div>
    </form>
  );
}
