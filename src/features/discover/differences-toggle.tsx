"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * "Show only differences" for the side-by-side page. Rows that read the same for every pick
 * carry `data-same`; this hides them with CSS, so the comparison itself stays server-rendered.
 */
export function DifferencesScope({
  sameCount,
  toolbar,
  children,
}: {
  /** How many rows read the same for every pick. */
  sameCount: number;
  /** Shown beside the switch (for example the "best value" legend). */
  toolbar?: ReactNode;
  children: ReactNode;
}) {
  const [only, setOnly] = useState(false);
  return (
    <div data-differences={only ? "only" : "all"} className="group/differences space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <button
            type="button"
            role="switch"
            aria-checked={only}
            disabled={sameCount === 0}
            onClick={() => setOnly((value) => !value)}
            className="group inline-flex min-h-11 items-center gap-3 rounded-control text-label-lg font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-55"
            data-testid="differences-switch"
          >
            <span
              aria-hidden="true"
              className={cn(
                "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors motion-reduce:transition-none",
                only
                  ? "border-action-secondary bg-action-secondary"
                  : "border-border-control bg-surface-sunken",
              )}
            >
              <span
                className={cn(
                  "absolute size-4.5 rounded-full bg-surface shadow-ambient-sm transition-transform motion-reduce:transition-none",
                  only ? "translate-x-[1.375rem]" : "translate-x-0.5",
                )}
              />
            </span>
            Show only differences
          </button>
          <span className="text-body-sm text-ink-muted" aria-live="polite">
            {sameCount === 0
              ? "Every row differs."
              : only
                ? `${sameCount} matching ${sameCount === 1 ? "row" : "rows"} hidden.`
                : `${sameCount} ${sameCount === 1 ? "row reads" : "rows read"} the same for all.`}
          </span>
        </div>
        {toolbar}
      </div>
      {children}
    </div>
  );
}
