"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useState } from "react";
import {
  THEME_PREFERENCES,
  THEME_PREFERENCE_LABELS,
  type ThemePreference,
} from "@/domain/display/theme";
import { useThemePreference } from "./use-theme";

const ICONS: Record<ThemePreference, typeof Sun> = { system: Monitor, light: Sun, dark: Moon };
const HINTS: Record<ThemePreference, string> = {
  system: "Light by day, dark at night, whenever your phone or computer switches.",
  light: "Warm ivory pages.",
  dark: "Deep, warm tones that are easier on the eyes in low light.",
};

const choice =
  "flex min-h-12 cursor-pointer items-start gap-3 rounded-control border border-border-control bg-surface px-4 py-3 text-body-md text-ink has-[:checked]:border-action-secondary has-[:checked]:bg-action-secondary-subtle";

/** Light, dark or match the device, applied as soon as it is chosen (ADR-041). */
export function AppearanceChoice() {
  const { preference, resolved, setPreference } = useThemePreference();
  const [announce, setAnnounce] = useState("");

  return (
    <div className="space-y-3">
      <fieldset className="space-y-2">
        <legend className="sr-only">Appearance</legend>
        {THEME_PREFERENCES.map((p) => {
          const Icon = ICONS[p];
          return (
            <label key={p} className={choice}>
              <input
                type="radio"
                name="theme"
                value={p}
                checked={p === preference}
                onChange={() => {
                  setPreference(p);
                  setAnnounce(`Appearance: ${THEME_PREFERENCE_LABELS[p]}.`);
                }}
                aria-describedby={`theme-hint-${p}`}
                className="mt-0.5 size-5 shrink-0 accent-action-secondary"
              />
              <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-ink-muted" />
              <span className="min-w-0 space-y-0.5">
                <span className="block font-semibold">{THEME_PREFERENCE_LABELS[p]}</span>
                <span id={`theme-hint-${p}`} className="block text-body-sm text-ink-muted">
                  {HINTS[p]}
                  {p === "system" && preference === "system" && ` Showing ${resolved} now.`}
                </span>
              </span>
            </label>
          );
        })}
      </fieldset>
      <p role="status" className="text-body-sm text-ink-muted">
        {announce}
      </p>
    </div>
  );
}
