"use client";

import { useLayoutEffect } from "react";
import { isGuestRoute, parseThemePreference, THEME_STORAGE_KEY } from "@/domain/display/theme";

/**
 * The head script sets data-theme before first paint. When React renders the document again on the
 * client (an error or not-found recovery), the attribute is dropped and the script does not run
 * again, so this puts the saved preference back. Guest pages are left to GuestThemeScope.
 */
export function ThemeRestore() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (root.hasAttribute("data-theme") || isGuestRoute(location.pathname)) return;
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    } catch {
      // Storage blocked: follow the device.
    }
    root.setAttribute("data-theme", parseThemePreference(saved));
  }, []);
  return null;
}
