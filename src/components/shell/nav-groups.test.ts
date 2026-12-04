import { describe, expect, it } from "vitest";
import { workspaceCrumbs, workspaceNavLocation, workspaceSections } from "./nav-groups";

const items = {
  home: [{ path: "shared", label: "Shared with you" }],
  vendors: [
    { path: "discover/venues", label: "Venues" },
    { path: "discover/vendors", label: "Vendor list" },
    { path: "discover/compare", label: "Compare quotes" },
    { path: "design", label: "Mood boards" },
    { path: "discover", label: "All saved" },
  ],
  plan: [
    { path: "plan", label: "Checklist", exact: true, aliases: ["plan/tasks", "plan/review-dates"] },
    { path: "plan/events", label: "Events" },
    { path: "plan/day-of", label: "Wedding day" },
  ],
  guests: [
    { path: "guests", label: "Guest list" },
    { path: "guests/invitations", label: "Invitations & RSVPs" },
    { path: "seating", label: "Seating" },
    { path: "plan/meals", label: "Meals" },
  ],
  money: [
    { path: "plan/budget", label: "Budget" },
    { path: "plan/budget/bookings", label: "Bookings & payments" },
  ],
  share: [{ path: "plan/packages", label: "Packages" }],
  settings: [
    { path: "settings/event", label: "Wedding details" },
    { path: "settings/regions", label: "Regions" },
    { path: "settings/members", label: "People & access" },
  ],
};

const groupOf = (path: string) => workspaceNavLocation(path, items, workspaceSections)?.group.key;
const crumbs = (path: string) =>
  workspaceCrumbs(path, items, workspaceSections).map((crumb) => crumb.label);

describe("workspace navigation", () => {
  it("lists Home, the five sections and Settings in order", () => {
    expect(workspaceSections.map((section) => section.label)).toEqual([
      "Home",
      "Vendors",
      "Plan",
      "Guests",
      "Money",
      "Share",
      "Settings",
    ]);
  });

  it("places checklist routes under Plan without capturing Money or Guests pages under plan/", () => {
    for (const path of ["plan", "plan/tasks/123", "plan/review-dates", "plan/events/1/seating"]) {
      expect(groupOf(path)).toBe("plan");
      expect(crumbs(path)).toContain("Plan");
    }
    expect(crumbs("plan/tasks/123")).toEqual(["Home", "Plan", "Checklist", "Task details"]);
    expect(groupOf("plan/budget/bookings/1")).toBe("money");
    expect(crumbs("plan/budget/bookings/1")).toEqual([
      "Home",
      "Money",
      "Budget",
      "Bookings & payments",
      "Booking details",
    ]);
    expect(groupOf("plan/meals")).toBe("guests");
    expect(groupOf("plan/packages/1")).toBe("share");
  });

  it("places discovery tools and their details under Vendors", () => {
    for (const path of [
      "discover/venues",
      "discover/vendors",
      "discover/compare/123",
      "design/123",
      "discover/123",
    ]) {
      expect(groupOf(path)).toBe("vendors");
      expect(crumbs(path)).toContain("Vendors");
    }
    expect(workspaceSections.map((section) => section.key)).not.toContain("prepare");
  });

  it("names the side-by-side pages under their list", () => {
    expect(crumbs("discover/venues/compare")).toEqual([
      "Home",
      "Vendors",
      "Venues",
      "Side by side",
    ]);
    expect(crumbs("discover/vendors/compare")).toEqual([
      "Home",
      "Vendors",
      "Vendor list",
      "Side by side",
    ]);
  });

  it("lands Guests on its overview and files guest details under the guest list", () => {
    expect(workspaceNavLocation("guests/overview", items, workspaceSections)).toEqual({
      group: expect.objectContaining({ key: "guests" }),
    });
    expect(crumbs("guests/overview")).toEqual(["Home", "Guests"]);
    expect(crumbs("guests/abc")).toEqual(["Home", "Guests", "Guest list", "Guest details"]);
    expect(groupOf("guests/invitations")).toBe("guests");
    expect(crumbs("seating")).toEqual(["Home", "Guests", "Seating"]);
  });

  it("keeps Shared with you under Home and wedding details under Settings", () => {
    expect(groupOf("shared")).toBe("home");
    expect(groupOf("settings/event")).toBe("settings");
    expect(crumbs("settings/members")).toEqual(["Home", "Settings", "People & access"]);
  });
});
