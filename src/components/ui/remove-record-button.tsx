"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useTrayActionState } from "@/components/ui/tray";

type State = { status: string; message?: string };

/**
 * "Remove venue", "Remove guest" and the like, placed beside an edit form's Save button. It
 * submits the surrounding form to its own action (the form already carries the record's id
 * and version), so it must be rendered inside that form. One click asks; a second confirms,
 * because it sits right next to Save.
 */
export function RemoveRecordButton<S extends State>({
  action,
  label,
  confirmText,
  extra,
}: {
  action: (state: S, form: FormData) => Promise<S>;
  /** For example "Remove venue". */
  label: string;
  /** What removing does, shown with the confirm button. */
  confirmText: string;
  /** An extra form field this action needs, added while confirming. */
  extra?: { name: string; value: string };
}) {
  const [state, removeAction, pending] = useTrayActionState(action, { status: "idle" } as S);
  const [confirming, setConfirming] = useState(false);
  const askRef = useRef<HTMLButtonElement>(null);
  const cancelled = useRef(false);
  // Cancel puts focus back on the button that asked.
  useEffect(() => {
    if (!confirming && cancelled.current) {
      cancelled.current = false;
      askRef.current?.focus();
    }
  }, [confirming]);

  if (!confirming) {
    return (
      <Button
        ref={askRef}
        type="button"
        variant="outline"
        disabled={pending}
        onClick={() => setConfirming(true)}
      >
        {label}
      </Button>
    );
  }
  return (
    <div
      role="group"
      aria-label={label}
      className="flex w-full flex-wrap items-center gap-3 rounded-card border border-border-hairline bg-surface-muted p-3"
    >
      <p className="w-full text-body-md text-ink">{confirmText}</p>
      {/* Only present while confirming, so a plain Save never carries it. */}
      {extra && <input type="hidden" name={extra.name} value={extra.value} />}
      <Button
        type="submit"
        variant="emphasis"
        size="sm"
        formAction={removeAction}
        disabled={pending}
        autoFocus
      >
        {pending ? "Removing…" : `Yes, ${label.charAt(0).toLowerCase()}${label.slice(1)}`}
      </Button>
      <Button
        type="button"
        variant="quiet"
        size="sm"
        onClick={() => {
          cancelled.current = true;
          setConfirming(false);
        }}
      >
        Cancel
      </Button>
      <div aria-live="polite" className="w-full empty:hidden">
        {state.status === "error" && (
          <p role="alert" className="text-body-md text-danger">
            {state.message}
          </p>
        )}
      </div>
    </div>
  );
}
