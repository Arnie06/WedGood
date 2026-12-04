import "server-only";

import type { WorkspaceNavItems } from "@/components/shell/nav-groups";
import { hasCapability, type WorkspaceAccess } from "@/server/auth/workspace-guard";
import { lodgingEnabled } from "@/server/lodging/flag";
import { guestEmailEnabled } from "@/server/rsvp/flags";

/**
 * Subpages of each workspace section, filtered by the member's permissions and enabled
 * features. Tools keep their URLs; this only decides where each one is listed
 * (docs/04-UX-FLOWS.md, ADR-042). Pages re-check access themselves.
 */
export function workspaceNavigation(access: WorkspaceAccess): WorkspaceNavItems {
  const guests = hasCapability(access, "guests.manage");
  const plan = hasCapability(access, "plan.edit");

  return {
    home: [
      { path: "plan/attention", label: "Needs attention" },
      {
        path: "shared",
        label: "Shared with you",
        description: "Review choices and comments your collaborators shared.",
      },
    ],
    vendors: [
      {
        path: "discover/venues",
        label: "Venues",
        description: "Find saved venues by location, capacity and price.",
      },
      {
        path: "discover/vendors",
        label: "Vendor list",
        description: "Track inquiries, contacts and proposals.",
      },
      {
        path: "discover/compare",
        label: "Compare quotes",
        description: "Compare options against the same planning scenario.",
      },
      {
        path: "design",
        label: "Mood boards",
        description: "Collect images, palettes and ideas.",
      },
      { path: "discover", label: "All saved" },
    ],
    plan: [
      {
        path: "plan",
        label: "Checklist",
        description: "Track tasks, owners and deadlines.",
        exact: true,
        aliases: ["plan/tasks", "plan/review-dates"],
      },
      { path: "plan/events", label: "Events", description: "Organize each wedding event." },
      {
        path: "plan/day-of",
        label: "Wedding day",
        description: "Schedule activities, assign owners and check guests in.",
      },
      ...(guests && lodgingEnabled()
        ? [
            {
              path: "plan/lodging",
              label: "Lodging",
              description: "Manage hotels and room blocks.",
            },
          ]
        : []),
    ],
    guests: [
      {
        path: "guests",
        label: "Guest list",
        description: "Manage people and households.",
      },
      ...(guests
        ? [
            {
              path: "guests/invitations",
              label: "Invitations & RSVPs",
              description:
                "Create event invitations, configure guest questions and follow replies.",
            },
          ]
        : []),
      ...(guests && guestEmailEnabled()
        ? [
            {
              path: "guests/messages",
              label: "Guest emails",
              description: "Review guest communications and delivery.",
            },
          ]
        : []),
      ...(guests && plan
        ? [
            {
              path: "website",
              label: "Guest website",
              description: "Edit, preview and publish wedding details.",
            },
          ]
        : []),
      ...(hasCapability(access, "seating.manage")
        ? [
            {
              path: "seating",
              label: "Seating",
              description: "Browse seating charts from your events.",
            },
          ]
        : []),
      {
        path: "plan/meals",
        label: "Meals",
        description: "Browse meal choices and totals from your events.",
      },
    ],
    money: [
      {
        path: "plan/budget",
        label: "Budget",
        description: "Track estimates, actual costs and event allocations.",
      },
      {
        path: "plan/budget/bookings",
        label: "Bookings & payments",
        description: "Track commitments, invoices, deposits and payment deadlines.",
      },
    ],
    share: hasCapability(access, "exports.create")
      ? [
          {
            path: "plan/packages",
            label: "Packages",
            description: "Create recipient-specific PDFs and CSVs from the plan.",
          },
        ]
      : [],
    settings: [
      {
        path: "settings/event",
        label: "Wedding details",
        description: "Set your date, location, guest target and budget.",
      },
      {
        path: "settings/regions",
        label: "Regions",
        description: "Your own groupings for venues and vendors, like “Wine country”.",
      },
      {
        path: "settings/display",
        label: "Display",
        description: "Choose how lists look: table, list or grid, and spacing.",
      },
      ...(hasCapability(access, "members.view")
        ? [
            {
              path: "settings/members",
              label: "People & access",
              description: "Invite collaborators and manage their permissions.",
            },
          ]
        : []),
    ],
  };
}
