"use client";

import { useCallback, useSyncExternalStore } from "react";
import {
  parseThemePreference,
  resolveTheme,
  THEME_STORAGE_KEY,
  type ThemePreference,
} from "@/domain/display/theme";

/**
 * A person's own light/dark preference (ADR-041), kept in this browser. Reads and writes are
 * guarded because storage can be blocked; the theme then simply follows the device.
 */
const CHANGE_EVENT = "wg-theme-change";
const DARK_QUERY = "(prefers-color-scheme: dark)";

function readPreference(): ThemePreference {
  try {
    return parseThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

function subscribePreference(onChange: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key !== THEME_STORAGE_KEY) return;
    // Another tab changed it: apply here too.
    document.documentElement.setAttribute("data-theme", readPreference());
    onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

function subscribeDevice(onChange: () => void): () => void {
  const query = window.matchMedia(DARK_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export function useThemePreference(): {
  preference: ThemePreference;
  resolved: "light" | "dark";
  setPreference: (next: ThemePreference) => void;
} {
  const preference = useSyncExternalStore<ThemePreference>(
    subscribePreference,
    readPreference,
    () => "system",
  );
  const deviceDark = useSyncExternalStore(
    subscribeDevice,
    () => window.matchMedia(DARK_QUERY).matches,
    () => false,
  );
  const setPreference = useCallback((next: ThemePreference) => {
    document.documentElement.setAttribute("data-theme", next);
    try {
      if (next === "system") window.localStorage.removeItem(THEME_STORAGE_KEY);
      else window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Not saved (private window or blocked storage); it still applies to this page.
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);
  return { preference, resolved: resolveTheme(preference, deviceDark), setPreference };
}
