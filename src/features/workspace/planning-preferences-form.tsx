"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { TextAreaField } from "@/components/ui/text-area-field";
import { TextField } from "@/components/ui/text-field";
import { useTrayActionState } from "@/components/ui/tray";
import {
  planningTextFields,
  type PlanningPreferences,
} from "@/domain/wedding/planning-preferences";
import { SCORE_KEYS, type ScoreKey, type ScoreWeights } from "@/domain/venues/scorecard";
import { VenueWeightsFields } from "@/features/venues/scorecard-forms";
import {
  savePlanningPreferences,
  type PlanningPreferencesState,
} from "@/server/workspace/planning-preferences";

const initialState: PlanningPreferencesState = { status: "idle" };

export function PlanningPreferencesForm({
  workspaceId,
  version,
  defaults,
  weights,
  openWeights = false,
}: {
  workspaceId: string;
  version: number;
  defaults: PlanningPreferences;
  weights: ScoreWeights;
  /** Start with the Venue scoring card open (when the tray was opened to change weights). */
  openWeights?: boolean;
}) {
  const [state, action, pending] = useTrayActionState(savePlanningPreferences, initialState);
  const invalid = state.status === "error" ? state : undefined;
  // Sticky: the ?weights=1 that opened the tray is cleared from the URL right after.
  const [startOpen] = useState(openWeights);
  const weightsRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!startOpen) return;
    // The tray opens itself after this effect; scroll once it is showing.
    const timer = window.setTimeout(() => weightsRef.current?.scrollIntoView({ block: "start" }));
    return () => window.clearTimeout(timer);
  }, [startOpen]);
  const weightsInvalid =
    invalid !== undefined &&
    (invalid.weightTotal !== undefined || SCORE_KEYS.some((k) => invalid.errors[k]));
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <input type="hidden" name="version" value={version} />
      <fieldset disabled={pending} className="min-w-0 space-y-4">
        <legend className="sr-only">Planning preferences</legend>
        {planningTextFields.map((field) => (
          <TextAreaField
            key={field.key}
            name={field.key}
            label={field.label}
            hint={"hint" in field ? field.hint : undefined}
            maxLength={600}
            defaultValue={invalid?.values[field.key] ?? defaults[field.key] ?? ""}
            error={invalid?.errors[field.key]}
          />
        ))}
        <TextField
          name="airportMinutes"
          label="Maximum travel time from a major airport (minutes)"
          inputMode="numeric"
          defaultValue={invalid?.values.airportMinutes ?? defaults.airportMinutes?.toString() ?? ""}
          error={invalid?.errors.airportMinutes}
        />
        <details
          ref={weightsRef}
          className="group scroll-mt-4 rounded-card border border-border-hairline"
          open={startOpen || weightsInvalid || undefined}
        >
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 px-4 text-label-lg font-semibold text-action-emphasis">
            Venue scoring weights
            <span aria-hidden="true" className="text-body-sm font-normal text-ink-muted">
              <span className="group-open:hidden">Show</span>
              <span className="hidden group-open:inline">Hide</span>
            </span>
          </summary>
          <fieldset className="min-w-0 px-4 pb-4">
            <legend className="sr-only">Venue scoring weights</legend>
            <VenueWeightsFields
              weights={
                Object.fromEntries(
                  SCORE_KEYS.map((k) => [k, invalid?.values[k] ?? String(weights[k])]),
                ) as Record<ScoreKey, string>
              }
              errors={invalid?.errors}
              disabled={pending}
            />
          </fieldset>
        </details>
      </fieldset>
      {invalid && (
        <p role="alert" className="text-body-md text-danger">
          {invalid.message}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save preferences"}
      </Button>
    </form>
  );
}
