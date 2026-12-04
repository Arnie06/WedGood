"use client";

import { Moon, Sun } from "lucide-react";
import { useThemePreference } from "./use-theme";

/**
 * Header switch between light and dark (ADR-041). One press flips what is showing now; "Match this
 * device" lives in Display settings.
 */
export function ThemeToggle() {
  const { resolved, setPreference } = useThemePreference();
  const next = resolved === "dark" ? "light" : "dark";
  const Icon = resolved === "dark" ? Sun : Moon;
  return (
    <button
      type="button"
      onClick={() => setPreference(next)}
      aria-label={next === "dark" ? "Switch to dark mode" : "Switch to light mode"}
      title={next === "dark" ? "Dark mode" : "Light mode"}
      className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-control border border-border-control text-ink hover:bg-surface-sunken"
    >
      <Icon aria-hidden="true" className="size-5" strokeWidth={1.5} />
    </button>
  );
}
