import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { CalendarDays, ListOrdered } from "lucide-react";
import { CollectionView, DateTile } from "@/components/ui/collection-view";
import { ViewToggle } from "@/components/ui/view-toggle";
import { formatEventDate, formatEventDateShort } from "@/domain/events/event";
import { kindLabel } from "@/features/timeline/format";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { loadEventLabels, loadTimelineCounts } from "@/server/timeline/queries";
import { pageView } from "@/server/display/view";

export const metadata: Metadata = { title: "Wedding day" };

const link = "font-semibold text-action-emphasis underline underline-offset-4";

export default async function DayOfIndexPage({
  params,
  searchParams,
}: {
  params: Promise<{ w: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const access = await requireWorkspace((await params).w);
  const query = await searchParams;
  const view = await pageView(access.wedding.id, query, "list");
  const base = `/app/${access.wedding.id}`;
  const [events, counts] = await Promise.all([
    loadEventLabels(access.wedding.id),
    loadTimelineCounts(access.wedding.id),
  ]);
  return (
    <div className="space-y-6">
      <header className="workspace-page-summary space-y-2">
        <h1 className="font-serif text-headline-mobile wrap-anywhere md:text-headline-lg">
          Wedding day
        </h1>
        <p className="text-body-lg text-ink-muted">
          An ordered agenda for each event, with who is in charge and how to reach them. Choose an
          event to build or print it.
        </p>
        {hasCapability(access, "exports.create") && (
          <p className="text-body-md text-ink-muted">
            <a
              href={`${base}/plan/calendar.ics`}
              download
              className={`${link} inline-flex min-h-11 items-center`}
            >
              Download calendar (.ics)
            </a>{" "}
            A snapshot of your event dates and scheduled agenda items. Contacts and notes are left
            out, and it will not update a calendar that already imported it.
          </p>
        )}
      </header>
      {events.length === 0 && (
        <Card className="space-y-3">
          <p className="text-body-md text-ink-muted">
            Add an event first, such as your ceremony or reception, then build its agenda.
          </p>
          <Link
            href={`${base}/guests/invitations`}
            className={`${link} inline-flex min-h-11 items-center`}
          >
            Events and invitations
          </Link>
        </Card>
      )}
      {events.length > 0 && (
        <div className="flex justify-end">
          <ViewToggle
            label="Wedding day view"
            path={`${base}/plan/day-of`}
            query={query}
            view={view}
          />
        </div>
      )}
      {events.length > 0 && (
        <CollectionView
          view={view}
          label="Event agendas"
          titleLabel="Event"
          testId="agenda-collection"
          sorting={{ path: `${base}/plan/day-of`, query }}
          columns={[
            { key: "date", label: "Date" },
            { key: "items", label: "Agenda" },
          ]}
          items={events.map((event) => {
            const n = counts.get(event.id) ?? 0;
            const kind = kindLabel(event.kind);
            return {
              key: event.id,
              title: event.name,
              href: `${base}/plan/day-of/${event.id}`,
              visual: <DateTile localDate={event.localDate} />,
              subtitle: kind.toLowerCase() === event.name.toLowerCase() ? null : kind,
              fields: [
                {
                  key: "date",
                  icon: CalendarDays,
                  sort: event.localDate,
                  value: formatEventDate(event.localDate) ?? "Date to be decided",
                  tableValue: formatEventDateShort(event.localDate) ?? "To be decided",
                },
                {
                  key: "items",
                  icon: ListOrdered,
                  sort: n,
                  value: n === 0 ? "No agenda yet" : `${n} ${n === 1 ? "item" : "items"}`,
                  labelled: false,
                },
              ],
              actions: (
                <Link
                  href={`${base}/plan/day-of/${event.id}`}
                  className={`${link} inline-flex min-h-11 items-center`}
                >
                  Open the agenda<span className="sr-only"> for {event.name}</span>
                </Link>
              ),
            };
          })}
        />
      )}
    </div>
  );
}
