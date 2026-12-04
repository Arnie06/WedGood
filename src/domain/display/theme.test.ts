import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  isGuestRoute,
  parseGuestTheme,
  parseThemePreference,
  resolveTheme,
  THEME_SCRIPT,
  THEME_STORAGE_KEY,
} from "./theme";

describe("parseThemePreference", () => {
  it.each([
    ["light", "light"],
    ["dark", "dark"],
    ["system", "system"],
    [null, "system"],
    ["DARK", "system"],
    ["sepia", "system"],
  ])("%s → %s", (input, expected) => {
    expect(parseThemePreference(input)).toBe(expected);
  });
});

describe("parseGuestTheme", () => {
  it("defaults to light", () => {
    expect(parseGuestTheme(undefined)).toBe("light");
    expect(parseGuestTheme("nonsense")).toBe("light");
  });
  it("keeps dark and system", () => {
    expect(parseGuestTheme("dark")).toBe("dark");
    expect(parseGuestTheme("system")).toBe("system");
  });
});

describe("isGuestRoute", () => {
  it.each(["/w/ana-and-sam", "/w/ana-and-sam/invite/abc", "/rsvp/abc", "/rsvp/party/abc", "/w"])(
    "%s is a guest page",
    (path) => expect(isGuestRoute(path)).toBe(true),
  );
  it.each([
    "/",
    "/app/123",
    "/app/123/website",
    "/app/123/website/preview",
    "/invite/abc",
    "/sign-in",
    "/wedding",
    "/rsvpx",
  ])("%s is not a guest page", (path) => expect(isGuestRoute(path)).toBe(false));
});

describe("resolveTheme", () => {
  it("follows the device only for system", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
});

/** Runs the real head script against a fake document and storage. */
function runScript(pathname: string, stored: string | null, storageThrows = false) {
  const attributes = new Map<string, string>();
  runInNewContext(THEME_SCRIPT, {
    document: {
      documentElement: { setAttribute: (k: string, v: string) => attributes.set(k, v) },
    },
    location: { pathname },
    localStorage: {
      getItem: (key: string) => {
        if (storageThrows) throw new Error("blocked");
        return key === THEME_STORAGE_KEY ? stored : null;
      },
    },
  });
  return attributes.get("data-theme");
}

describe("THEME_SCRIPT", () => {
  it("applies the saved preference in the app", () => {
    expect(runScript("/app/1", "dark")).toBe("dark");
    expect(runScript("/app/1", "light")).toBe("light");
  });
  it("follows the device when nothing valid is saved", () => {
    expect(runScript("/app/1", null)).toBe("system");
    expect(runScript("/sign-in", "<script>")).toBe("system");
  });
  it("follows the device when storage is blocked", () => {
    expect(runScript("/app/1", null, true)).toBe("system");
  });
  it("leaves guest pages on the light default", () => {
    expect(runScript("/w/ana-and-sam", "dark")).toBeUndefined();
    expect(runScript("/rsvp/token", "dark")).toBeUndefined();
  });
});
