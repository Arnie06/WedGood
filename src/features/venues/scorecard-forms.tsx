"use client";

import { CircleAlert } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { useTrayActionState } from "@/components/ui/tray";
import {
  DEFAULT_WEIGHTS,
  SCORE_CATEGORIES,
  SCORE_KEYS,
  SCORE_LABELS,
  type ScoreKey,
  type ScoreWeights,
  type VenueScores,
} from "@/domain/venues/scorecard";
import { saveVenueScores, type VenueScoresState } from "@/server/candidates/actions";

const RATINGS = ["", "1", "2", "3", "4", "5"] as const;

/** One radio row per category: "Not rated" then 1 to 5. Native radios keep arrow keys. */
function RatingRow({
  category,
  weight,
  value,
  error,
}: {
  category: (typeof SCORE_CATEGORIES)[number];
  weight: number;
  value: string;
  error: string | undefined;
}) {
  const id = useId();
  const [picked, setPicked] = useState(value);
  return (
    <fieldset
      className="min-w-0 space-y-2 border-t border-border-hairline pt-4 first:border-t-0 first:pt-0"
      aria-describedby={`${id}-consider${error ? ` ${id}-error` : ""}`}
    >
      <legend className="flex w-full flex-wrap items-baseline justify-between gap-x-3 text-label-lg font-semibold">
        <span>{category.label}</span>
        <span className="text-body-sm font-normal text-ink-muted">Counts {weight}%</span>
      </legend>
      <p id={`${id}-consider`} className="text-body-sm text-ink-muted italic">
        {category.consider}
      </p>
      <div className="flex flex-wrap gap-2">
        {RATINGS.map((r) => (
          <label key={r || "none"} className="relative">
            <input
              type="radio"
              name={category.key}
              value={r}
              checked={picked === r}
              onChange={() => setPicked(r)}
              aria-label={r === "" ? "Not rated" : `${r}, ${SCORE_LABELS[Number(r)]}`}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-control border border-border-control bg-surface px-3 text-body-md font-semibold text-ink peer-checked:border-action-secondary peer-checked:bg-action-secondary peer-checked:text-on-action-secondary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus"
            >
              {r === "" ? "–" : r}
            </span>
          </label>
        ))}
      </div>
      <p className="text-body-sm text-ink-muted" aria-live="polite">
        {picked === "" ? "Not rated yet" : `${picked} · ${SCORE_LABELS[Number(picked)]}`}
      </p>
      {error && (
        <p id={`${id}-error`} className="flex items-start gap-1.5 text-body-sm text-danger">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      )}
    </fieldset>
  );
}

export function VenueScoresForm({
  workspaceId,
  candidateId,
  version,
  scores,
  weights,
}: {
  workspaceId: string;
  candidateId: string;
  version: number;
  scores: VenueScores;
  weights: ScoreWeights;
}) {
  const [state, action, pending] = useTrayActionState(saveVenueScores, {
    status: "idle",
  } as VenueScoresState);
  const failed = state.status === "error" ? state : undefined;
  return (
    <form action={action} className="space-y-5" noValidate>
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <input type="hidden" name="candidateId" value={candidateId} />
      <input type="hidden" name="version" value={version} />
      <p className="text-body-md text-ink-muted">
        1 is poor and 5 is excellent. Leave a category unrated until you know; it is left out of the
        score, never counted as zero.
      </p>
      <div className="space-y-4">
        {SCORE_CATEGORIES.map((c) => (
          <RatingRow
            key={c.key}
            category={c}
            weight={weights[c.key]}
            value={failed?.values[c.key] ?? scores[c.key]?.toString() ?? ""}
            error={failed?.fieldErrors[c.key]}
          />
        ))}
      </div>
      <div aria-live="polite" className="min-h-6">
        {failed && (
          <p role="alert" className="text-body-md text-danger">
            {failed.message}
          </p>
        )}
      </div>
      <Button type="submit" variant="primary" disabled={pending} className="w-full sm:w-auto">
        {pending ? "Saving…" : "Save ratings"}
      </Button>
    </form>
  );
}

/**
 * The seven weight inputs with a live total, for embedding in a larger form (the Planning
 * preferences tray). Inputs are controlled, so the total stays in step as people type.
 */
export function VenueWeightsFields({
  weights,
  errors,
  disabled,
}: {
  weights: Record<ScoreKey, string>;
  errors?: Partial<Record<ScoreKey, string>> | undefined;
  disabled?: boolean | undefined;
}) {
  const [values, setValues] = useState<Record<ScoreKey, string>>(weights);
  const total = SCORE_KEYS.reduce((sum, k) => {
    const n = Number(values[k]);
    return sum + (Number.isFinite(n) ? n : 0);
  }, 0);
  const isDefault = SCORE_KEYS.every((k) => values[k] === String(DEFAULT_WEIGHTS[k]));
  return (
    <div className="space-y-4">
      <p className="text-body-sm text-ink-muted">
        How much each category counts toward a venue&apos;s weighted score and rank. Whole
        percentages that add up to 100; set one to 0 to leave it out.
      </p>
      {SCORE_CATEGORIES.map((c) => (
        <TextField
          key={c.key}
          name={c.key}
          label={`${c.label} (%)`}
          hint={c.consider}
          inputMode="numeric"
          autoComplete="off"
          maxLength={3}
          value={values[c.key]}
          disabled={disabled}
          onChange={(e) => setValues((v) => ({ ...v, [c.key]: e.target.value }))}
          error={errors?.[c.key]}
        />
      ))}
      <p
        aria-live="polite"
        className={
          total === 100
            ? "text-body-md font-semibold text-action-secondary"
            : "text-body-md font-semibold text-danger"
        }
      >
        Total {total}%{total === 100 ? "" : ". The weights need to add up to 100%."}
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled || isDefault}
        onClick={() =>
          setValues(
            Object.fromEntries(SCORE_KEYS.map((k) => [k, String(DEFAULT_WEIGHTS[k])])) as Record<
              ScoreKey,
              string
            >,
          )
        }
      >
        Use the suggested weights
      </Button>
    </div>
  );
}
