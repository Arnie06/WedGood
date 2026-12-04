"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { TextAreaField } from "@/components/ui/text-area-field";
import { RichNoteField } from "@/components/ui/rich-note-field";
import {
  loadHouseholdForEdit,
  saveHousehold,
  type HouseholdEditData,
} from "@/server/guests/actions";

/** Keep guest saves from discarding an open household edit. */
export function guardHouseholdEditor(event: FormEvent<HTMLFormElement>) {
  const editor = event.currentTarget.querySelector<HTMLElement>("[data-household-editor]");
  if (editor) {
    event.preventDefault();
    event.stopPropagation();
    editor.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus();
  }
}

export function HouseholdPicker({
  workspaceId,
  householdNames,
  defaultValue = "",
  error,
  hint,
}: {
  workspaceId: string;
  householdNames: readonly string[];
  defaultValue?: string;
  error?: string | undefined;
  hint: string;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const [selection, setSelection] = useState(defaultValue);
  const [names, setNames] = useState<readonly string[]>(householdNames);
  const [editor, setEditor] = useState<{
    household: HouseholdEditData | null;
    name: string;
    address: string;
    notes: string;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const normalized = selection.replace(/\s+/g, " ").trim();
  useEffect(() => {
    if (restoreFocus.current && !editor && !pending) {
      trigger.current?.focus();
      restoreFocus.current = false;
    }
  }, [editor, pending]);
  const existing = names.some((name) => name.toLowerCase() === normalized.toLowerCase());

  async function open() {
    setPending(true);
    setMessage("");
    setErrors({});
    try {
      const result = await loadHouseholdForEdit(workspaceId, normalized);
      if (result.status === "error") setMessage(result.message);
      else {
        const h = result.household;
        setEditor({
          household: h,
          name: h?.name ?? normalized,
          address: h?.address ?? "",
          notes: h?.notes ?? "",
        });
      }
    } catch {
      setMessage("Could not load this household. Try again.");
    }
    setPending(false);
  }

  async function save() {
    if (!editor || pending) return;
    setPending(true);
    setMessage("");
    setErrors({});
    const form = new FormData();
    form.set("workspaceId", workspaceId);
    if (editor.household) {
      form.set("householdId", editor.household.id);
      form.set("version", String(editor.household.version));
    }
    form.set("name", editor.name);
    form.set("address", editor.address);
    form.set("notes", editor.notes);
    try {
      const result = await saveHousehold({ status: "idle" }, form);
      if (result.status === "error") {
        setErrors(result.fieldErrors);
        setMessage(result.message);
      } else if (result.status === "ok") {
        const name = editor.name.replace(/\s+/g, " ").trim();
        setNames((current) => [...current.filter((n) => n !== editor.household?.name), name]);
        setSelection(name);
        setEditor(null);
        setMessage("Household saved.");
        restoreFocus.current = true;
      }
    } catch {
      setMessage(
        "Could not confirm the household was saved. Reload household information before retrying.",
      );
    }
    setPending(false);
  }

  return (
    <div className="space-y-2" data-household-editor={editor || pending ? "" : undefined}>
      <TextField
        label="Household (optional)"
        labelAction={
          normalized ? (
            <button
              ref={trigger}
              type="button"
              className="ml-auto min-h-11 text-right text-body-sm font-semibold text-action-emphasis underline underline-offset-4 disabled:opacity-55"
              onClick={open}
              disabled={pending || Boolean(editor)}
              aria-expanded={Boolean(editor)}
              aria-controls={`${id}-editor`}
            >
              {pending && !editor
                ? "Loading household…"
                : existing
                  ? "Edit household"
                  : "Add household information"}
            </button>
          ) : null
        }
        name="household"
        list={id}
        value={selection}
        onChange={(event) => {
          setSelection(event.target.value);
          setEditor(null);
          setMessage("");
        }}
        disabled={pending || Boolean(editor)}
        maxLength={120}
        autoComplete="off"
        hint={hint}
        error={error}
      />
      {/* Disabled selectors must still submit their selection with the guest. */}
      {(pending || editor) && <input type="hidden" name="household" value={selection} />}
      <datalist id={id}>
        {names.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {editor && (
        <fieldset
          id={`${id}-editor`}
          disabled={pending}
          className="min-w-0 space-y-4 rounded-card border border-border-hairline p-4"
          onKeyDown={(event) => {
            if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
              event.preventDefault();
              void save();
            }
          }}
        >
          <legend className="px-2 text-label-lg font-semibold">Household information</legend>
          <p className="text-body-sm italic text-ink-muted">
            Changes apply to everyone in this household. Save household information separately
            before saving guests.
          </p>
          <TextField
            label="Household name"
            autoFocus
            value={editor.name}
            onChange={(e) => setEditor({ ...editor, name: e.target.value })}
            required
            maxLength={120}
            error={errors.name}
          />
          <TextAreaField
            label="Mailing address"
            value={editor.address}
            onChange={(e) => setEditor({ ...editor, address: e.target.value })}
            maxLength={300}
            rows={2}
            hint="Private. Used for invitations by post."
            error={errors.address}
          />
          <RichNoteField
            label="Household notes"
            defaultValue={editor.notes}
            onValueChange={(notes) =>
              setEditor((current) => (current ? { ...current, notes } : null))
            }
            maxLength={500}
            error={errors.notes}
          />
          <div className="flex flex-wrap gap-2">
            <Button onClick={save} disabled={pending}>
              {pending ? "Saving household…" : "Save household"}
            </Button>
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => {
                setEditor(null);
                setErrors({});
                setMessage("");
                restoreFocus.current = true;
              }}
            >
              Cancel
            </Button>
          </div>
        </fieldset>
      )}
      <p
        role={Object.keys(errors).length ? "alert" : "status"}
        className="text-body-sm text-ink-muted"
      >
        {message}
      </p>
    </div>
  );
}
