import { AddGuestsForm } from "@/features/guests/add-guests-form";
import { CircleAlert, Mail, Phone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { WorkspacePageHeading } from "@/components/shell/workspace-page-heading";
import { ButtonLink } from "@/components/ui/button";
import { TrayButton } from "@/components/ui/tray";
import { Card } from "@/components/ui/card";
import {
  CollectionView,
  Initials,
  type CollectionColumn,
  type CollectionGroup,
} from "@/components/ui/collection-view";
import { ViewToggle } from "@/components/ui/view-toggle";
import { nameKey } from "@/domain/guests/import";
import {
  ANSWER_LABELS,
  answerOf,
  describeSeat,
  isOverallReplyFilter,
  isReplyFilter,
  matchesOverallReply,
  matchesReply,
  needsMeal,
  needsSeat,
  overallReplyTotals,
  replyTotals,
  type GuestEventAnswer,
  type GuestReplies,
  type GuestReply,
} from "@/domain/guests/replies";
import { plainNote } from "@/domain/notes/rich-notes";
import { GuestFilters } from "@/features/guests/guest-filters";
import { GuestRowMenu } from "@/features/guests/guest-row-menu";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { loadEventRecords } from "@/server/events/queries";
import { loadGuestNotes, loadGuests, type GuestRecord } from "@/server/guests/queries";
import { loadGuestEventAnswers, loadGuestReplies } from "@/server/guests/replies";
import { pageView } from "@/server/display/view";

export const metadata: Metadata = { title: "Guest list" };

const link = "font-semibold text-action-emphasis underline underline-offset-4";

type Query = {
  q?: string;
  age?: string;
  tag?: string;
  view?: string;
  event?: string;
  reply?: string;
  layout?: string;
};

export default async function GuestsPage({
  params,
  searchParams,
}: {
  params: Promise<{ w: string }>;
  searchParams: Promise<Query>;
}) {
  const { w } = await params;
  const query = await searchParams;
  const access = await requireWorkspace(w);
  const wid = access.wedding.id;
  const base = `/app/${wid}`;
  const layout = await pageView(wid, query, "list");

  if (!hasCapability(access, "guests.manage")) {
    return (
      <div className="max-w-3xl space-y-4">
        <h1 className="font-serif text-headline-mobile wrap-anywhere md:text-headline-lg">
          Guest list
        </h1>
        <Card>
          <p className="text-body-md">
            The guest list holds private contact details, so it is limited to the workspace owner
            and partner. Ask them if you need a guest&apos;s details.
          </p>
        </Card>
      </div>
    );
  }

  const [data, events] = await Promise.all([loadGuests(wid), loadEventRecords(wid)]);
  const showArchived = query.view === "archived";
  // Replies follow event_demand, which leaves archived guests out, so the archived view has none.
  const event = showArchived ? undefined : events.find((e) => e.id === query.event);
  const canSeePrivate = hasCapability(access, "guests.sensitive.read");
  // One event: its answers, meals and seats. No event: each guest's answers across all events.
  const replies = event ? await loadGuestReplies(wid, event.id) : null;
  const eventAnswers =
    !event && !showArchived && events.length > 0 ? await loadGuestEventAnswers(wid) : null;
  const notes = event && canSeePrivate ? await loadGuestNotes(wid) : null;
  const reply = replies
    ? isReplyFilter(query.reply) && (replies.asksMeal || query.reply !== "no_meal")
      ? query.reply
      : ""
    : eventAnswers && isOverallReplyFilter(query.reply)
      ? query.reply
      : "";
  const active = data.guests.filter((g) => !g.archived);
  const archivedCount = data.guests.length - active.length;
  const allTags = [...new Set(active.flatMap((g) => g.tags))].sort((a, b) => a.localeCompare(b));

  const q = (query.q ?? "").trim().slice(0, 100);
  const qKey = nameKey(q);
  const age = query.age === "adult" || query.age === "child" ? query.age : "";
  const tag = allTags.includes(query.tag ?? "") ? (query.tag ?? "") : "";
  const filtering = q !== "" || age !== "" || tag !== "" || reply !== "";
  const matches = (g: GuestRecord) =>
    (qKey === "" ||
      nameKey(g.fullName).includes(qKey) ||
      (g.email ?? "").toLowerCase().includes(q.toLowerCase())) &&
    (age === "" || g.ageGroup === age) &&
    (tag === "" || g.tags.includes(tag)) &&
    (replies === null || !isReplyFilter(reply) || matchesReply(replies.byGuest.get(g.id), reply)) &&
    (eventAnswers === null ||
      !isOverallReplyFilter(reply) ||
      matchesOverallReply(eventAnswers.get(g.id), reply));
  const visible = data.guests.filter((g) => g.archived === showArchived).filter(matches);

  const households = new Map(data.households.map((h) => [h.id, h]));
  const activeHouseholds = new Set(active.flatMap((g) => (g.householdId ? [g.householdId] : [])))
    .size;
  const groups = new Map<string, GuestRecord[]>();
  for (const g of visible) {
    const key = g.householdId ?? "";
    groups.set(key, [...(groups.get(key) ?? []), g]);
  }
  const ordered = [...groups.entries()].sort(([a], [b]) => {
    if (a === "") return 1;
    if (b === "") return -1;
    return (households.get(a)?.name ?? "").localeCompare(households.get(b)?.name ?? "");
  });
  const adults = active.filter((g) => g.ageGroup === "adult").length;
  const children = active.filter((g) => g.ageGroup === "child").length;
  const totals = replies
    ? replyTotals(
        active.map((g) => g.id),
        replies,
      )
    : null;
  const overallTotals = eventAnswers
    ? overallReplyTotals(
        active.map((g) => g.id),
        eventAnswers,
      )
    : null;
  const eventNames = new Map(events.map((e) => [e.id, e.name]));
  const eventOrder = new Map(events.map((e, i) => [e.id, i]));
  const replyHref = (f: string) => `${base}/guests?event=${event?.id ?? ""}&reply=${f}`;

  return (
    <div className="space-y-6">
      <WorkspacePageHeading
        title="Guest list"
        description={
          active.length > 0 && (
            <>
              {active.length} {active.length === 1 ? "guest" : "guests"} · {activeHouseholds}{" "}
              {activeHouseholds === 1 ? "household" : "households"} · {adults}{" "}
              {adults === 1 ? "adult" : "adults"} · {children}{" "}
              {children === 1 ? "child" : "children"}
              {active.length - adults - children > 0 &&
                ` · ${active.length - adults - children} age unspecified`}
            </>
          )
        }
        actions={
          <>
            <TrayButton
              label="Add a guest"
              title="Add a guest"
              openOnParam="add"
              description="Add one or more people at a time. Only a name is required."
            >
              <AddGuestsForm
                workspaceId={wid}
                householdNames={data.households.map((h) => h.name)}
                showPrivate={canSeePrivate}
              />
            </TrayButton>
            <ButtonLink href={`${base}/guests/import`} variant="outline">
              Import a spreadsheet
            </ButtonLink>
          </>
        }
      />

      <section aria-labelledby="list" className="space-y-4">
        {data.guests.length > 0 && (
          <>
            <GuestFilters
              base={base}
              q={q}
              age={age}
              tag={tag}
              allTags={allTags}
              events={showArchived ? [] : events.map((e) => ({ id: e.id, name: e.name }))}
              event={event?.id ?? ""}
              reply={reply}
              asksMeal={replies?.asksMeal ?? false}
              showArchived={showArchived}
              filtering={filtering || event !== undefined}
              layout={query.layout ? layout : undefined}
            />

            {overallTotals && (
              <p className="text-body-sm text-ink-muted">
                All events: {overallTotals.yes} attending an event · {overallTotals.waiting} waiting
                on an answer · {overallTotals.no} not attending any · {overallTotals.not_invited}{" "}
                not invited to any
              </p>
            )}
            {event && totals && (
              <div className="space-y-1 text-body-sm">
                <p className="text-ink-muted">
                  {event.name}: {totals.yes} attending · {totals.waiting} waiting · {totals.no} not
                  attending · {totals.not_invited} not invited
                </p>
                {(totals.not_seated > 0 || (replies?.asksMeal && totals.no_meal > 0)) && (
                  <ul className="flex flex-wrap gap-x-4">
                    {replies?.asksMeal && totals.no_meal > 0 && reply !== "no_meal" && (
                      <li>
                        <Link
                          href={replyHref("no_meal")}
                          className={`${link} inline-flex min-h-11 items-center`}
                        >
                          {totals.no_meal} attending without a meal
                        </Link>
                      </li>
                    )}
                    {totals.not_seated > 0 && reply !== "not_seated" && (
                      <li>
                        <Link
                          href={replyHref("not_seated")}
                          className={`${link} inline-flex min-h-11 items-center`}
                        >
                          {totals.not_seated} attending, not seated
                        </Link>
                      </li>
                    )}
                  </ul>
                )}
              </div>
            )}
          </>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div>
            <h2 id="list" className="font-serif text-headline-sm">
              {showArchived ? "Archived guests" : "Your guests"}
            </h2>
            {data.guests.length > 0 && (
              <p role="status" className="text-body-sm text-ink-muted">
                Showing {visible.length} {visible.length === 1 ? "guest" : "guests"}
                {filtering ? " that match" : ""}.
              </p>
            )}
          </div>
          {data.guests.length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <ViewToggle
                label="Guest list view"
                path={`${base}/guests`}
                query={query}
                view={layout}
              />
            </div>
          )}
        </div>

        {ordered.length === 0 ? (
          <Card>
            <p className="text-body-md text-ink-muted">
              {data.guests.length === 0
                ? "No guests yet. Use Add a guest above, or import a spreadsheet."
                : "No guests match. Try clearing the filters."}
            </p>
          </Card>
        ) : (
          <CollectionView
            view={layout}
            label={showArchived ? "Archived guests" : "Your guests"}
            titleLabel="Guest"
            titleStyle="sans"
            headingLevel={3}
            testId="guest-collection"
            sorting={{ path: `${base}/guests`, query }}
            groupLabel="Household"
            columns={
              [
                { key: "email", label: "Email" },
                { key: "phone", label: "Phone" },
                ...(replies
                  ? [
                      { key: "meal", label: "Meal" },
                      { key: "seat", label: "Seat" },
                    ]
                  : [
                      { key: "age", label: "Age" },
                      { key: "tags", label: "Tags", sortable: false },
                    ]),
                ...(notes
                  ? [{ key: "notes", label: "Dietary and access", wrap: true, sortable: false }]
                  : []),
                ...(eventAnswers
                  ? [{ key: "events", label: "Replies by event", wrap: true, sortable: false }]
                  : []),
              ] satisfies CollectionColumn[]
            }
            groups={ordered.map(([hid, members]): CollectionGroup => {
              const h = households.get(hid);
              const address = canSeePrivate ? h?.address?.trim() : null;
              return {
                key: hid || "none",
                label: h ? h.name : "No household",
                heading: (
                  <>
                    {h ? h.name : "Individual guests"}
                    {address && (
                      <span className="block font-normal whitespace-pre-line">{address}</span>
                    )}
                  </>
                ),
                items: members.map((g) => {
                  const guestReply = replies?.byGuest.get(g.id);
                  const note = notes?.get(g.id);
                  const showNote =
                    guestReply !== undefined && guestReply.answer !== "no" && hasNote(note);
                  const ageTags = <AgeTags guest={g} />;
                  const hasAgeTags = Boolean(g.ageGroup || g.tags.length > 0);
                  const r = replies ? replyValues(guestReply, replies) : null;
                  return {
                    key: g.id,
                    testId: "guest-row",
                    title: g.fullName,
                    href: `${base}/guests/${g.id}`,
                    visual: <Initials name={g.fullName} />,
                    status: replies ? [answerStatus(guestReply)] : undefined,
                    subtitle: [
                      guestReply?.isPlusOne ? "Plus-one" : null,
                      guestReply?.replyClosed ? "Reply date passed" : null,
                    ]
                      .filter(Boolean)
                      .join(" · "),
                    fields: [
                      // The list shows both on one line; the table has a column for each.
                      {
                        key: "contact",
                        icon: g.email ? Mail : Phone,
                        value: [g.email, g.phone].filter(Boolean).join(" · ") || null,
                      },
                      { key: "email", value: g.email ?? null, tableOnly: true },
                      { key: "phone", value: g.phone ?? null, tableOnly: true },
                      ...(r
                        ? [
                            { key: "meal", value: r.meal, sort: guestReply?.meal ?? null },
                            {
                              key: "seat",
                              value: r.seat,
                              sort: guestReply?.seat ? describeSeat(guestReply.seat) : null,
                            },
                            { key: "ageTags", value: hasAgeTags ? ageTags : null },
                          ]
                        : [
                            { key: "ageTags", value: hasAgeTags ? ageTags : null },
                            {
                              key: "age",
                              value:
                                g.ageGroup === "adult"
                                  ? "Adult"
                                  : g.ageGroup === "child"
                                    ? "Child"
                                    : null,
                              tableOnly: true,
                            },
                            {
                              key: "tags",
                              value:
                                g.tags.length > 0 ? (
                                  <AgeTags guest={{ ...g, ageGroup: null }} />
                                ) : null,
                              tableOnly: true,
                            },
                          ]),
                      ...(notes
                        ? [
                            {
                              key: "notes",
                              value: showNote ? <NoteCell note={note} /> : null,
                            },
                          ]
                        : []),
                      ...(eventAnswers
                        ? [
                            {
                              key: "events",
                              value: (
                                <EventAnswers
                                  answers={eventAnswers.get(g.id)}
                                  names={eventNames}
                                  order={eventOrder}
                                />
                              ),
                            },
                          ]
                        : []),
                    ],
                    // Archived guests are restored from their page, so they have no menu.
                    actions: g.archived ? null : (
                      <GuestRowMenu
                        workspaceId={wid}
                        guestId={g.id}
                        version={g.version}
                        name={g.fullName}
                      />
                    ),
                  };
                }),
              };
            })}
          />
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-4 text-body-sm">
          <a href={`${base}/guests/export`} className={`${link} inline-flex min-h-11 items-center`}>
            Download the list as CSV
          </a>
          {showArchived ? (
            <Link href={`${base}/guests`} className={link}>
              Back to your guests
            </Link>
          ) : archivedCount > 0 ? (
            <Link href={`${base}/guests?view=archived`} className={link}>
              View {archivedCount} archived {archivedCount === 1 ? "guest" : "guests"}
            </Link>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function Flag({ children }: { children: string }) {
  return (
    <span className="inline-flex items-start gap-1 font-semibold text-status-pending-fg">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      {children}
    </span>
  );
}

const ANSWER_TONES = {
  yes: "confirmed",
  waiting: "pending",
  no: "neutral",
  not_invited: "neutral",
} as const;

/** The guest's answer for the chosen event, as a status. */
function answerStatus(reply: GuestReply | undefined) {
  const answer = answerOf(reply);
  return { tone: ANSWER_TONES[answer], label: ANSWER_LABELS[answer] };
}

/** Age group and tags, as small chips. */
function AgeTags({ guest }: { guest: GuestRecord }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
      {guest.ageGroup && (
        <span className="text-body-sm text-ink-muted">
          {guest.ageGroup === "adult" ? "Adult" : "Child"}
        </span>
      )}
      {guest.tags.map((t) => (
        <span
          key={t}
          className="max-w-full rounded-full bg-status-neutral-bg px-2 py-0.5 text-body-sm wrap-anywhere text-status-neutral-fg"
        >
          {t}
        </span>
      ))}
    </span>
  );
}

/** Answer, meal and seat for the chosen event, for the table and grid views. */
function replyValues(reply: GuestReply | undefined, replies: GuestReplies) {
  const answer = answerOf(reply);
  const meal = !reply || reply.answer !== "yes" ? "—" : !replies.asksMeal ? "Not asked" : null;
  const seat = reply?.seat ? describeSeat(reply.seat) : null;
  return {
    answer: (
      <>
        {ANSWER_LABELS[answer]}
        {reply?.isPlusOne && " (plus-one)"}
        {reply?.replyClosed && <span className="block text-ink-muted">Reply date passed</span>}
      </>
    ),
    meal: meal ?? (needsMeal(reply) ? <Flag>Not chosen</Flag> : reply?.meal),
    seat: needsSeat(reply) ? (
      <Flag>{seat ? `Not confirmed (${seat})` : "Not seated"}</Flag>
    ) : (
      (seat ?? "—")
    ),
  };
}

const hasNote = (n: { dietary: string | null; accessibility: string | null } | undefined) =>
  Boolean(n && (n.dietary || n.accessibility));

function NoteCell({
  note,
}: {
  note: { dietary: string | null; accessibility: string | null } | undefined;
}) {
  if (!hasNote(note)) return <span className="text-ink-muted">—</span>;
  return (
    <ul className="space-y-0.5">
      {note?.dietary && (
        <li className="wrap-anywhere whitespace-pre-line">
          <span className="font-semibold">Diet:</span> {plainNote(note.dietary)}
        </li>
      )}
      {note?.accessibility && (
        <li className="wrap-anywhere whitespace-pre-line">
          <span className="font-semibold">Access:</span> {plainNote(note.accessibility)}
        </li>
      )}
    </ul>
  );
}

/** Every event this guest is invited to with the answer, in the order the events are listed. */
function EventAnswers({
  answers,
  names,
  order,
}: {
  answers: readonly GuestEventAnswer[] | undefined;
  names: ReadonlyMap<string, string>;
  order: ReadonlyMap<string, number>;
}) {
  if (!answers || answers.length === 0) {
    return <span className="text-ink-muted">Not invited to any event</span>;
  }
  const sorted = [...answers].sort(
    (a, b) => (order.get(a.eventId) ?? 0) - (order.get(b.eventId) ?? 0),
  );
  return (
    <ul className="space-y-0.5">
      {sorted.map((a) => (
        <li key={a.eventId} className="wrap-anywhere">
          <span className="font-semibold">{names.get(a.eventId) ?? "An event"}:</span>{" "}
          {ANSWER_LABELS[a.answer]}
          {a.isPlusOne && " (plus-one)"}
        </li>
      ))}
    </ul>
  );
}
