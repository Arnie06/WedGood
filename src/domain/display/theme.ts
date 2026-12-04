/**
 * Light and dark themes (ADR-041). Pure rules shared by the no-flash script, the toggles and the
 * server. A person's own choice is a per-browser display preference; guest pages instead follow the
 * couple's choice for their wedding and never a visitor's or a member's saved preference.
 */

/** What a person picks for themselves. "system" follows the device. */
export const THEME_PREFERENCES = ["system", "light", "dark"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

export const THEME_PREFERENCE_LABELS: Record<ThemePreference, string> = {
  system: "Match this device",
  light: "Light",
  dark: "Dark",
};

/** What the couple picks for guest pages. Light unless they choose otherwise. */
export const GUEST_THEMES = ["light", "dark", "system"] as const;
export type GuestTheme = (typeof GUEST_THEMES)[number];
export const DEFAULT_GUEST_THEME: GuestTheme = "light";

export const GUEST_THEME_LABELS: Record<GuestTheme, string> = {
  light: "Light",
  dark: "Dark",
  system: "Match each guest's device",
};

/** localStorage key for a person's own preference. */
export const THEME_STORAGE_KEY = "wg-theme";

export function parseThemePreference(value: unknown): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

export function parseGuestTheme(value: unknown): GuestTheme {
  return value === "dark" || value === "system" ? value : DEFAULT_GUEST_THEME;
}

/**
 * Guest-facing routes: the public website and RSVP links. They take the couple's theme, so a
 * member's own preference must not leak onto them (and a guest has no saved preference).
 */
const GUEST_ROUTE = /^\/(w|rsvp)(\/|$)/;
export function isGuestRoute(pathname: string): boolean {
  return GUEST_ROUTE.test(pathname);
}

/** The theme actually shown for a preference, given whether the device prefers dark. */
export function resolveTheme(preference: ThemePreference, deviceDark: boolean): "light" | "dark" {
  if (preference === "system") return deviceDark ? "dark" : "light";
  return preference;
}

/**
 * Runs in <head> before first paint. Sets data-theme on <html> from the saved preference, except on
 * guest routes, which keep the light default until the page applies the couple's choice. Built
 * from the constants above so the script and the app can never disagree.
 */
export const THEME_SCRIPT = `(function(){var d=document.documentElement;try{if(${GUEST_ROUTE.toString()}.test(location.pathname))return;var t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});d.setAttribute("data-theme",t==="light"||t==="dark"?t:"system")}catch(e){d.setAttribute("data-theme","system")}})()`;
