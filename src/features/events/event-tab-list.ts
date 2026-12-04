/**
 * The event page's sections. Each is a child route of the event, so the header card stays put and
 * only the panel below changes; the URL names the section, so it can be bookmarked, shared and
 * reached with Back. `segment` is the child route ("" is the event's own page, the venue).
 *
 * Kept out of the client tab component: a value exported from a "use client" module reaches server
 * code as a client reference, not as the array.
 */
export type EventTab = { segment: string; label: string };

export const EVENT_TABS: readonly EventTab[] = [
  { segment: "", label: "Venue" },
  { segment: "vendors", label: "Vendors" },
  { segment: "guests", label: "Guests" },
  { segment: "meals", label: "Meals" },
  { segment: "seating", label: "Seating" },
  { segment: "agenda", label: "Agenda" },
  { segment: "budget", label: "Budget" },
];
