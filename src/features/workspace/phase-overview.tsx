import { CalendarDays, ChevronRight, CircleDollarSign, Users } from "lucide-react";
import Link from "next/link";
import { planningPhases, type PhaseKey } from "@/components/shell/nav-groups";
import { WorkspacePageHeading } from "@/components/shell/workspace-page-heading";
import { Card } from "@/components/ui/card";
import { TrayButton } from "@/components/ui/tray";
import { formatDateOnly, parseDateOnly, todayInZone } from "@/domain/dates/date-only";
import { formatMinor } from "@/domain/money/money";
import { nextSteps, progress } from "@/domain/tasks/summary";
import { planningTextFields } from "@/domain/wedding/planning-preferences";
import { DashboardMetric, DashboardMetrics } from "@/features/home/dashboard-overview";
import { viewCommitment } from "@/features/ledger/view";
import { toSummary } from "@/features/plan/mappers";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { loadBudgetInputs, summarizeBudgetInputs } from "@/server/budget/view";
import { loadTasks } from "@/server/plan/queries";
import { loadEventLabels } from "@/server/timeline/queries";
import { workspaceNavigation } from "@/server/workspace/navigation";
import { loadWeddingSettings } from "@/server/workspace/queries";
import { AirportForm } from "./airport-form";
import { PlanningPreferencesForm } from "./planning-preferences-form";
import { SCORE_CATEGORIES } from "@/domain/venues/scorecard";

const descriptions: Record<PhaseKey, string> = {
  vendors: "Find, compare and book the venue and vendors that fit your plans.",
  plan: "Your checklist, events and the wedding day itself.",
  guests: "Who’s invited, what they see and how they reply.",
  money: "See what you expect to spend, what’s been paid and what’s due.",
  share: "Turn your plans into handoffs for the people helping you.",
};

export async function PhaseOverview({
  phase,
  workspaceId,
  openWeights = false,
}: {
  phase: PhaseKey;
  workspaceId: string;
  /** Vendors only: open Planning preferences at the venue scoring weights (?weights=1). */
  openWeights?: boolean;
}) {
  const access = await requireWorkspace(workspaceId);
  const id = access.wedding.id;
  const base = `/app/${id}`;
  const tools = workspaceNavigation(access)[phase] ?? [];

  return (
    <div className="space-y-6">
      <WorkspacePageHeading title={planningPhases[phase].label} description={descriptions[phase]} />
      {phase === "vendors" && (
        <PreferencesSummary
          id={id}
          base={base}
          canEdit={hasCapability(access, "settings.edit")}
          openWeights={openWeights}
        />
      )}
      {phase === "plan" && <PlanSummary id={id} base={base} timezone={access.wedding.timezone} />}
      {phase === "money" && <MoneySummary id={id} base={base} />}
      {tools.length > 0 ? (
        <ul
          aria-label={`${planningPhases[phase].label} tools`}
          className="grid gap-3 sm:grid-cols-2"
        >
          {tools.map((tool) => (
            <li key={tool.path} className="min-w-0">
              <Link
                href={`${base}/${tool.path}`}
                className="flex min-h-16 items-center justify-between gap-3 rounded-card border border-border-hairline bg-surface px-4 py-3 hover:bg-surface-sunken"
              >
                <span className="space-y-1">
                  <span className="block font-semibold text-action-emphasis">{tool.label}</span>
                  {tool.description && (
                    <span className="block text-body-sm text-ink-muted">{tool.description}</span>
                  )}
                </span>
                <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-ink-muted" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Card>
          <p className="text-body-md text-ink-muted">
            Ask a workspace owner for access to these tools.
          </p>
        </Card>
      )}
      {phase === "share" && <EventLinks id={id} base={base} handoff />}
    </div>
  );
}

async function PreferencesSummary({
  id,
  base,
  canEdit,
  openWeights,
}: {
  id: string;
  base: string;
  canEdit: boolean;
  openWeights: boolean;
}) {
  const settings = await loadWeddingSettings(id);
  const preferences = settings.planningPreferences;
  const facts: { label: string; value: string }[] = planningTextFields.flatMap(({ key, label }) => {
    const value = preferences[key];
    if (!value) return [];
    // Once a date is chosen, the earlier wish is kept for reference only.
    if (key === "dates" && settings.date) {
      return [{ label: `${label} (before your date was set)`, value }];
    }
    return [{ label, value }];
  });
  if (preferences.airportMinutes !== undefined) {
    facts.push({
      label: "Travel time from major airports",
      value: `Up to ${preferences.airportMinutes} minutes`,
    });
  }
  const airportEstimate = settings.airportTravelMinutes;
  const weights = settings.venueScoreWeights;
  facts.push({
    label: "Venue scoring weights",
    value: SCORE_CATEGORIES.filter((c) => weights[c.key] > 0)
      .map((c) => `${c.label} ${weights[c.key]}%`)
      .join(" · "),
  });
  const hasPreferences = facts.length > 1;
  return (
    <>
      <DashboardMetrics>
        <DashboardMetric
          icon={CalendarDays}
          label="Wedding date"
          value={settings.date ? formatDateOnly(parseDateOnly(settings.date)) : "Still deciding"}
          note={settings.location ?? undefined}
          href={`${base}/settings/event`}
        />
        <DashboardMetric
          icon={Users}
          label="Guest target"
          value={settings.targetGuestCount?.toLocaleString("en-US") ?? "Set a target"}
          href={`${base}/settings/event`}
        />
        <DashboardMetric
          icon={CircleDollarSign}
          label="Budget target"
          value={
            settings.targetBudgetMinor === null
              ? "Set a target"
              : formatMinor(settings.targetBudgetMinor, settings.baseCurrency)
          }
          href={`${base}/settings/event`}
        />
      </DashboardMetrics>
      <Card as="section" aria-labelledby="planning-preferences" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="planning-preferences" className="font-serif text-headline-sm">
            Planning preferences
          </h2>
          {canEdit && (
            <TrayButton
              label={hasPreferences ? "Edit preferences" : "Set preferences"}
              title="Planning preferences"
              variant="outline"
              size="sm"
              openOnParam="weights"
            >
              <PlanningPreferencesForm
                workspaceId={id}
                version={settings.version}
                defaults={preferences}
                weights={weights}
                openWeights={openWeights}
              />
            </TrayButton>
          )}
        </div>
        {facts.length ? (
          <dl className="grid gap-4 sm:grid-cols-2">
            {facts.map(({ label, value }) => (
              <div key={label}>
                <dt className="font-semibold">{label}</dt>
                <dd className="text-body-sm text-ink-muted whitespace-pre-line wrap-anywhere">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-body-md text-ink-muted">Your saved preferences will appear here.</p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-hairline pt-3">
          <div>
            <h3 id="airport-estimate" className="font-semibold">
              Estimated airport travel time
            </h3>
            <p className="text-body-sm text-ink-muted">
              {airportEstimate === null
                ? "How long it takes from the nearest major airports to your wedding location."
                : `About ${airportEstimate} min from the nearest major airports`}
            </p>
          </div>
          {canEdit && (
            <TrayButton
              label={airportEstimate === null ? "Add travel time" : "Edit travel time"}
              title="Estimated airport travel time"
              variant="outline"
              size="sm"
              description="Estimate the trip from the nearest major airports to your wedding location."
            >
              <AirportForm workspaceId={id} version={settings.version} minutes={airportEstimate} />
            </TrayButton>
          )}
        </div>
      </Card>
    </>
  );
}

async function PlanSummary({ id, base, timezone }: { id: string; base: string; timezone: string }) {
  const tasks = (await loadTasks(id)).map(toSummary);
  const { done, total } = progress(tasks);
  const [next] = nextSteps(tasks, todayInZone(timezone), 1);
  return (
    <div className="grid gap-3 sm:grid-cols-2 sm:items-start">
      <EventLinks id={id} base={base} />
      <Card as="section" aria-labelledby="plan-progress" className="space-y-2">
        <h2 id="plan-progress" className="font-serif text-headline-sm">
          Checklist progress
        </h2>
        <p className="text-body-md text-ink-muted">
          {total
            ? `${done} of ${total} tasks complete`
            : "Your checklist is ready for its first task."}
        </p>
        {next && (
          <Link href={`${base}/plan#task-${next.id}`} className="tool-link text-action-emphasis">
            {next.title}
          </Link>
        )}
        <p className="border-t border-border-hairline pt-2 text-body-sm text-ink-muted">
          <a
            href={`${base}/plan/calendar.ics`}
            download
            className="tool-link font-semibold text-action-emphasis"
          >
            Download calendar (.ics)
          </a>{" "}
          A snapshot of your event dates and agenda for your own calendar app.
        </p>
      </Card>
    </div>
  );
}

async function EventLinks({
  id,
  base,
  handoff = false,
}: {
  id: string;
  base: string;
  handoff?: boolean;
}) {
  const events = await loadEventLabels(id);
  return (
    <Card as="section" aria-labelledby="phase-events" className="space-y-2">
      <h2 id="phase-events" className="font-serif text-headline-sm">
        {handoff ? "Coordinator handoffs" : "Your events"}
      </h2>
      {events.length > 0 ? (
        <ul className="divide-y divide-border-hairline">
          {events.map((event) => (
            <li key={event.id}>
              <Link
                href={
                  handoff
                    ? `${base}/plan/day-of/${event.id}/handoff`
                    : `${base}/plan/events/${event.id}`
                }
                className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 py-2 text-body-sm"
              >
                <span className="font-semibold text-action-emphasis wrap-anywhere">
                  {event.name}
                </span>
                <span className="text-ink-muted">
                  {event.localDate
                    ? formatDateOnly(parseDateOnly(event.localDate))
                    : "Date to be decided"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-body-md text-ink-muted">No wedding events yet.</p>
      )}
    </Card>
  );
}

async function MoneySummary({ id, base }: { id: string; base: string }) {
  const [settings, inputs] = await Promise.all([loadWeddingSettings(id), loadBudgetInputs(id)]);
  const summary = summarizeBudgetInputs(inputs, settings);
  const today = todayInZone(settings.timezone);
  const scheduled = inputs.ledger.commitments
    .filter((commitment) => commitment.status === "active")
    .map((commitment) => viewCommitment(inputs.ledger, commitment, today));
  const overdue = scheduled.reduce((total, booking) => total + booking.schedule.overdueMinor, 0);
  const upcoming = scheduled
    .flatMap(({ commitment, schedule }) =>
      schedule.rows
        .filter((entry) => entry.status === "upcoming" || entry.status === "partly_covered")
        .map((entry) => ({ ...entry, commitment })),
    )
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn))
    .slice(0, 3);
  const money = (amount: number) => formatMinor(amount, settings.baseCurrency);
  const headroom = summary.headroomMinor;
  const hasForecast = inputs.budget.items.length > 0 || scheduled.length > 0;
  const forecastNote =
    headroom === null
      ? "Budget target to be set"
      : headroom < 0
        ? `${money(-headroom)} over budget`
        : summary.incomplete
          ? "Some costs are still unknown"
          : `${money(headroom)} below your target`;

  return (
    <>
      <DashboardMetrics>
        <DashboardMetric
          icon={CircleDollarSign}
          label="Projected total"
          value={
            hasForecast
              ? `${summary.incomplete ? "At least " : ""}${money(summary.forecastMinor)}`
              : "Add costs"
          }
          note={forecastNote}
          href={`${base}/plan/budget`}
        />
        <DashboardMetric
          icon={CircleDollarSign}
          label="Paid to date"
          value={money(summary.netPaidMinor)}
          note="After recorded refunds"
          href={`${base}/plan/budget/bookings`}
        />
        <DashboardMetric
          icon={CalendarDays}
          label="Outstanding on bookings"
          value={money(summary.outstandingMinor)}
          note={overdue > 0 ? `${money(overdue)} past due on payment schedules` : undefined}
          href={`${base}/plan/budget/bookings`}
        />
      </DashboardMetrics>
      <Card as="section" aria-labelledby="upcoming-payments" className="space-y-2">
        <h2 id="upcoming-payments" className="font-serif text-headline-sm">
          Upcoming scheduled payments
        </h2>
        {upcoming.length ? (
          <ul className="divide-y divide-border-hairline">
            {upcoming.map((entry) => (
              <li key={entry.id}>
                <Link
                  href={`${base}/plan/budget/bookings/${entry.commitment.id}`}
                  className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 py-2 text-body-sm"
                >
                  <span className="font-semibold text-action-emphasis wrap-anywhere">
                    {entry.commitment.title}
                  </span>
                  <span>
                    {money(entry.amountMinor - entry.coveredMinor)} · {formatDateOnly(entry.dueOn)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-body-md text-ink-muted">
            No upcoming payments on your booking schedules.
          </p>
        )}
      </Card>
    </>
  );
}
