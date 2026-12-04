"use client";

import { ChevronDown, Plus } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { RichNoteField } from "@/components/ui/rich-note-field";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { HouseholdPicker, guardHouseholdEditor } from "./household-picker";
import { saveGuest } from "@/server/guests/actions";

const fields = [
  "fullName",
  "email",
  "phone",
  "ageGroup",
  "tags",
  "dietary",
  "accessibility",
  "notes",
] as const;
type Card = { id: string; errors: Record<string, string> };
const newCard = (): Card => ({ id: crypto.randomUUID(), errors: {} });

export function AddGuestsForm({
  workspaceId,
  householdNames,
  showPrivate,
}: {
  workspaceId: string;
  householdNames: readonly string[];
  showPrivate: boolean;
}) {
  const listId = useId();
  const [cards, setCards] = useState<Card[]>(() => [{ id: `${listId}-initial`, errors: {} }]);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [names, setNames] = useState<Record<string, string>>({});
  const keys = useRef<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setMessage("");
    const source = new FormData(event.currentTarget);
    const remaining: Card[] = [];
    let saved = 0;
    for (const card of cards) {
      const form = new FormData();
      form.set("workspaceId", workspaceId);
      const key = keys.current[card.id] ?? crypto.randomUUID();
      keys.current[card.id] = key;
      form.set("idempotencyKey", key);
      form.set("household", String(source.get("household") ?? ""));
      for (const field of fields) form.set(field, String(source.get(`${card.id}.${field}`) ?? ""));
      try {
        const result = await saveGuest({ status: "idle" }, form);
        if (result.status === "ok") saved++;
        else if (result.status === "error")
          remaining.push({ ...card, errors: { ...result.fieldErrors, _message: result.message } });
        else remaining.push({ ...card, errors: { _message: "Please try again." } });
      } catch {
        remaining.push({
          ...card,
          errors: { _message: "Could not confirm this guest was saved. Please try again." },
        });
      }
    }
    setCollapsed(new Set());
    setCards(remaining.length ? remaining : [newCard()]);
    setMessage(
      remaining.length
        ? `${saved} saved. Check the remaining guest ${remaining.length === 1 ? "card" : "cards"} and try again.`
        : `${saved} ${saved === 1 ? "guest" : "guests"} added.`,
    );
    setPending(false);
  }

  return (
    <form onSubmitCapture={guardHouseholdEditor} onSubmit={submit} className="space-y-5" noValidate>
      <HouseholdPicker
        workspaceId={workspaceId}
        householdNames={householdNames}
        hint="Choose an existing household or type a new name. This applies to every guest below."
      />
      <div className="space-y-4">
        {cards.map((card, index) => {
          const name = (field: string) => `${card.id}.${field}`;
          return (
            <fieldset
              key={card.id}
              className="min-w-0 rounded-card border border-border-hairline bg-surface-sunken px-4 py-2"
            >
              <legend className="px-2 text-label-lg font-semibold">Guest {index + 1}</legend>
              <button
                type="button"
                aria-expanded={!collapsed.has(card.id)}
                aria-controls={`${card.id}-fields`}
                className="flex min-h-11 w-full items-center justify-between gap-3 text-left font-semibold text-action-emphasis"
                onClick={() =>
                  setCollapsed((current) => {
                    const next = new Set(current);
                    if (next.has(card.id)) next.delete(card.id);
                    else next.add(card.id);
                    return next;
                  })
                }
              >
                <span>{names[card.id] || `Guest ${index + 1}`}</span>
                <ChevronDown
                  aria-hidden="true"
                  className={`size-5 shrink-0 ${collapsed.has(card.id) ? "" : "rotate-180"}`}
                />
              </button>
              <div
                id={`${card.id}-fields`}
                hidden={collapsed.has(card.id)}
                className="space-y-4 pt-3"
              >
                <TextField
                  label="Name"
                  name={name("fullName")}
                  onChange={(event) =>
                    setNames((current) => ({ ...current, [card.id]: event.target.value }))
                  }
                  required
                  maxLength={120}
                  autoComplete="off"
                  error={card.errors.fullName}
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    label="Email"
                    name={name("email")}
                    type="email"
                    maxLength={254}
                    autoComplete="off"
                    error={card.errors.email}
                  />
                  <TextField
                    label="Phone"
                    name={name("phone")}
                    type="tel"
                    maxLength={30}
                    autoComplete="off"
                    error={card.errors.phone}
                  />
                  <SelectField
                    label="Adult or child"
                    name={name("ageGroup")}
                    error={card.errors.ageGroup}
                  >
                    <option value="">Not set</option>
                    <option value="adult">Adult</option>
                    <option value="child">Child</option>
                  </SelectField>
                  <TextField
                    label="Tags"
                    hint="Separate with commas."
                    name={name("tags")}
                    autoComplete="off"
                    error={card.errors.tags}
                  />
                </div>
                {showPrivate && (
                  <details
                    className="rounded-card border border-border-hairline p-4"
                    open={
                      Boolean(
                        card.errors.dietary || card.errors.accessibility || card.errors.notes,
                      ) || undefined
                    }
                  >
                    <summary className="min-h-11 cursor-pointer font-semibold text-action-emphasis">
                      Details
                    </summary>
                    <div className="space-y-4">
                      <p className="text-body-sm text-ink-muted">
                        Only people with access to private details can see these. They are left out
                        of exports and never shown to guests.
                      </p>
                      <RichNoteField
                        label="Dietary needs or allergies"
                        name={name("dietary")}
                        maxLength={500}
                        error={card.errors.dietary}
                      />
                      <RichNoteField
                        label="Accessibility needs"
                        name={name("accessibility")}
                        maxLength={500}
                        error={card.errors.accessibility}
                      />
                      <RichNoteField
                        label="Private notes"
                        name={name("notes")}
                        maxLength={500}
                        error={card.errors.notes}
                      />
                    </div>
                  </details>
                )}
                {card.errors.household && (
                  <p role="alert" className="text-body-sm text-danger">
                    Household: {card.errors.household}
                  </p>
                )}
                {card.errors._message && (
                  <p role="alert" className="text-body-sm text-danger">
                    {card.errors._message}
                  </p>
                )}
                {cards.length > 1 && (
                  <div className="flex justify-center">
                    <Button
                      variant="quiet"
                      onClick={() =>
                        setCards((current) => current.filter((item) => item.id !== card.id))
                      }
                      disabled={pending}
                      aria-label={`Remove guest ${index + 1}`}
                    >
                      Remove
                    </Button>
                  </div>
                )}
              </div>
            </fieldset>
          );
        })}
      </div>
      <Button
        variant="outline"
        disabled={pending}
        onClick={() => setCards((current) => [...current, newCard()])}
      >
        <Plus aria-hidden="true" className="size-5" /> Add another guest
      </Button>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : cards.length === 1 ? "Add guest" : `Add ${cards.length} guests`}
        </Button>
      </div>
      <p aria-live="polite" className="text-body-md text-action-secondary">
        {message}
      </p>
    </form>
  );
}
