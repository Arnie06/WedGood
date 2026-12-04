"use client";

import { useRef, useState } from "react";
import { ALLOWED_MIME_TYPES, quoteFileLimitError } from "@/domain/documents/validate";
import { useTrayActionState } from "@/components/ui/tray";
import { Button } from "@/components/ui/button";
import { RichNoteField } from "@/components/ui/rich-note-field";
import { TextField } from "@/components/ui/text-field";
import type { ProposalField } from "@/domain/proposals/input";
import type { ProposalActionState } from "@/server/proposals/actions";

export type ProposalFormDefaults = Record<ProposalField, string>;
type Action = (state: ProposalActionState, form: FormData) => Promise<ProposalActionState>;

/** Quote details and where they came from. Create and edit share it. */
export function ProposalForm({
  action,
  defaults,
  hidden,
  submitLabel,
  pendingLabel,
  acceptFiles = false,
}: {
  action: Action;
  defaults: ProposalFormDefaults;
  hidden: Record<string, string>;
  submitLabel: string;
  pendingLabel: string;
  acceptFiles?: boolean;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [state, formAction, pending] = useTrayActionState(
    async (previous: ProposalActionState, form: FormData) => {
      // Empty native file inputs submit a placeholder; send only files the user selected.
      if (!fileInput.current?.files?.length) form.delete("quoteFiles");
      return action(previous, form);
    },
    { status: "idle" } satisfies ProposalActionState,
  );
  const [fileLimitError, setFileLimitError] = useState<string | null>(null);
  const echoed = state.status === "error" ? state.values : undefined;
  const errors = state.status === "error" ? state.fieldErrors : {};
  const v = (k: ProposalField) => echoed?.[k] ?? defaults[k];
  return (
    <form action={formAction} className="space-y-5" noValidate>
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <TextField
        label="Name this quote"
        name="title"
        required
        maxLength={160}
        autoComplete="off"
        placeholder="e.g. Saturday package, 120 guests"
        defaultValue={v("title")}
        error={errors.title}
      />
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField
          label="Date you received it"
          hint="Optional."
          name="receivedOn"
          type="date"
          defaultValue={v("receivedOn")}
          error={errors.receivedOn}
        />
        <TextField
          label="Quote is valid until"
          hint="Optional. Check the quote for an expiry."
          name="validUntil"
          type="date"
          defaultValue={v("validUntil")}
          error={errors.validUntil}
        />
      </div>
      <fieldset className="space-y-3">
        <legend className="text-label-lg font-semibold">Quote source</legend>
        <TextField
          label="Link to the quote"
          name="sourceUrl"
          type="url"
          autoComplete="off"
          placeholder="https://"
          defaultValue={v("sourceUrl")}
          error={errors.sourceUrl}
        />
        {acceptFiles && (
          <TextField
            label="Upload quote files"
            name="quoteFiles"
            ref={fileInput}
            type="file"
            multiple
            accept={ALLOWED_MIME_TYPES.join(",")}
            hint="Optional. Add up to five PDFs or images, 10 MB total."
            error={fileLimitError ?? errors.quoteFiles}
            onChange={(event) =>
              setFileLimitError(quoteFileLimitError(Array.from(event.target.files ?? [])))
            }
          />
        )}
      </fieldset>
      <RichNoteField
        label="Notes"
        hint="Optional. What was promised, what to ask next."
        name="notes"
        defaultValue={v("notes")}
        error={errors.notes}
      />
      <div aria-live="polite" className="min-h-6">
        {state.status === "error" && (
          <p role="alert" className="text-body-md text-danger">
            {state.message}
          </p>
        )}
        {state.status === "ok" && (
          <p className="text-body-md text-action-secondary">{state.message}</p>
        )}
      </div>
      <Button
        type="submit"
        variant="primary"
        disabled={pending || fileLimitError !== null}
        className="w-full sm:w-auto"
      >
        {pending ? pendingLabel : submitLabel}
      </Button>
    </form>
  );
}
