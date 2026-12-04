import type { Metadata } from "next";
import { randomUUID } from "node:crypto";
import { CalendarX, Link2, UserRound } from "lucide-react";
import Link from "next/link";
import { WorkspacePageHeading } from "@/components/shell/workspace-page-heading";
import { Card, CardTitle } from "@/components/ui/card";
import {
  CollectionView,
  type CollectionItem,
  type CollectionSorting,
} from "@/components/ui/collection-view";
import { ViewToggle } from "@/components/ui/view-toggle";
import type { ListView } from "@/domain/display/view";
import { ProgressBar } from "@/components/ui/progress-bar";
import { TrayButton } from "@/components/ui/tray";
import { todayInZone } from "@/domain/dates/date-only";
import { previewReschedule } from "@/domain/tasks/schedule";
import {
  linkPath,
  linkValue,
  parseLinkValue,
  type LinkOption,
  type TaskLink,
} from "@/domain/tasks/links";
import { groupTasks, progress } from "@/domain/tasks/summary";
import { cn } from "@/lib/cn";
import { ArchiveTaskForm, GenerateChecklistForm } from "@/features/plan/plan-actions";
import { dueLabel, isOverdue } from "@/features/plan/format";
import { toScheduled, toSummary } from "@/features/plan/mappers";
import { TaskForm } from "@/features/plan/task-form";
import { TaskLinkFilter } from "@/features/plan/task-link-filter";
import { TaskToggle } from "@/features/plan/task-toggle";
import { createTask, updateTask } from "@/server/plan/actions";
import {
  linkLabel,
  linkOptions,
  loadLinkTargets,
  targetsByValue,
  type LinkTarget,
} from "@/server/plan/links";
import { loadAssigneeOptions, loadTasks, type TaskRecord } from "@/server/plan/queries";
import { hasCapability, requireWorkspace } from "@/server/auth/workspace-guard";
import { loadWeddingSettings } from "@/server/workspace/queries";
import { pageView } from "@/server/display/view";

export const metadata: Metadata = { title: "Checklist" };

const link = "font-semibold text-action-emphasis underline underline-offset-4";

export default async function PlanPage({
  params,
  searchParams,
}: {
  params: Promise<{ w: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const access = await requireWorkspace((await params).w);
  const query = await searchParams;
  const base = `/app/${access.wedding.id}`;
  const canEdit = hasCapability(access, "plan.edit");
  const view = await pageView(access.wedding.id, query, "list");
  const [settings, allTasks, assignees, targets] = await Promise.all([
    loadWeddingSettings(access.wedding.id),
    loadTasks(access.wedding.id),
    loadAssigneeOptions(access.wedding.id),
    loadLinkTargets(access.wedding.id),
  ]);
  const today = todayInZone(settings.timezone);
  const targetMap = targetsByValue(targets);
  // `?about=kind:id` shows only the to-dos about one venue, vendor, event or hotel.
  const aboutRaw = typeof query.about === "string" ? query.about : "";
  const aboutParsed = parseLinkValue(aboutRaw);
  const about: TaskLink | null = aboutParsed.ok ? aboutParsed.link : null;
  const aboutName = about ? linkLabel(targetMap, about) : null;
  const tasks = about
    ? allTasks.filter((t) => t.link !== null && linkValue(t.link) === linkValue(about))
    : allTasks;
  const filterOptions = filterChoices(allTasks, targetMap);
  const addLinks = linkOptions(targets);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const names = new Map(assignees.map((a) => [a.userId, a.label]));
  const groups = groupTasks(tasks.map(toSummary), today);
  const { done, total } = progress(tasks.map(toSummary));
  const drift = previewReschedule(settings.date, allTasks.map(toScheduled)).moves.length;
  const hasTemplate = allTasks.some((t) => t.templateKey !== null);

  const sections: { key: "overdue" | "upcoming" | "unscheduled"; title: string; empty?: string }[] =
    [
      { key: "overdue", title: "Needs attention" },
      { key: "upcoming", title: "Coming up" },
      { key: "unscheduled", title: "No date yet" },
    ];

  return (
    <div className="space-y-6">
      <WorkspacePageHeading
        title="Checklist"
        description={
          settings.date
            ? "Suggested task dates follow your wedding date."
            : "Set a wedding date to schedule your suggested tasks."
        }
        actions={
          canEdit && (
            <TrayButton
              label="Add a task"
              title="Add a task"
              openOnParam="add"
              description="Leave the date blank if you're not sure yet."
            >
              <TaskForm
                action={createTask}
                rotateKey
                compact
                autoFocusTitle
                assignees={assignees}
                links={addLinks}
                submitLabel="Add task"
                pendingLabel="Adding…"
                defaults={{
                  title: "",
                  notes: "",
                  dueDate: "",
                  assignee: "",
                  link: about ? linkValue(about) : "",
                }}
                hidden={{ workspaceId: access.wedding.id, idempotencyKey: randomUUID() }}
              />
            </TrayButton>
          )
        }
      />

      {drift > 0 && (
        <Card className="border-border-control">
          <CardTitle>Your wedding date changed</CardTitle>
          <p className="mt-2 text-body-md text-ink-muted">
            {drift} flexible {drift === 1 ? "task doesn't" : "tasks don't"} match it yet. Nothing
            moves until you review the changes.
          </p>
          <p className="mt-3">
            <Link href={`${base}/plan/review-dates`} className={link}>
              Review the new dates
            </Link>
          </p>
        </Card>
      )}

      {(filterOptions.length > 0 || about) && (
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
          <TaskLinkFilter
            path={`${base}/plan`}
            query={query}
            options={filterOptions}
            value={aboutRaw}
          />
          {about && aboutName && (
            <p className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 text-body-md">
              {aboutName.known && !aboutName.archived && (
                <Link href={linkPath(access.wedding.id, about)} className={link}>
                  Open {aboutName.name}
                </Link>
              )}
              <Link href={withoutAbout(`${base}/plan`, query)} className={link}>
                Show all tasks
              </Link>
            </p>
          )}
        </div>
      )}

      {about && tasks.length === 0 && (
        <Card>
          <CardTitle>No tasks about {aboutName?.name ?? "this"} yet</CardTitle>
          <p className="mt-2 text-body-md text-ink-muted">
            {canEdit
              ? "Add one with \u201cAdd a task\u201d; it will be linked to this automatically."
              : "Tasks linked to it will show here."}
          </p>
        </Card>
      )}

      {total > 0 && (
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <div className="min-w-0 max-w-lg flex-1 basis-56">
            <ProgressBar
              label="Checklist progress"
              value={done}
              max={total}
              valueText={`${done} of ${total} done`}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <ViewToggle label="Checklist view" path={`${base}/plan`} query={query} view={view} />
          </div>
        </div>
      )}

      {about && total === 0 ? null : total === 0 ? (
        <Card>
          <CardTitle>Start with a suggested checklist</CardTitle>
          <p className="mt-2 text-body-md text-ink-muted">
            A planning checklist from about a year out to the week of the wedding. You can edit,
            reschedule or remove anything.
          </p>
          <div className="mt-4">
            {canEdit ? (
              <GenerateChecklistForm
                workspaceId={access.wedding.id}
                label="Add the suggested checklist"
              />
            ) : (
              <p className="text-body-md text-ink-muted">
                You can view the checklist. Ask the workspace owner to add tasks.
              </p>
            )}
          </div>
        </Card>
      ) : (
        <>
          {view === "table" ? (
            // The table is one sortable run of every task; its status says which section it is in.
            <TaskCollection
              view="table"
              label="Checklist"
              tasks={[
                ...groups.overdue,
                ...groups.upcoming,
                ...groups.unscheduled,
                ...groups.done,
              ].map((t) => byId.get(t.id)!)}
              section={
                new Map(
                  (
                    [
                      ...sections.map((x) => ({ key: x.key, title: x.title })),
                      { key: "done" as const, title: "Done" },
                    ] as const
                  ).flatMap((x) => groups[x.key].map((t) => [t.id, x] as const)),
                )
              }
              sorting={{ path: `${base}/plan`, query }}
              workspaceId={access.wedding.id}
              today={today}
              assignee={names}
              assignees={assignees}
              targets={targetMap}
              canEdit={canEdit}
            />
          ) : (
            <>
              {sections.map(({ key, title }) =>
                groups[key].length === 0 ? null : (
                  <section key={key} aria-labelledby={`h-${key}`} className="space-y-3">
                    <h2 id={`h-${key}`} className="font-serif text-headline-sm">
                      {title}{" "}
                      <span className="text-body-md text-ink-muted">({groups[key].length})</span>
                    </h2>
                    {(() => {
                      const list = groups[key];
                      // Overdue always shows in full; long groups show the first few and fold the rest.
                      const head = key === "overdue" ? list : list.slice(0, VISIBLE_PER_GROUP);
                      const rest = key === "overdue" ? [] : list.slice(VISIBLE_PER_GROUP);
                      const shown = (rows: typeof list) => (
                        <TaskCollection
                          view={view}
                          label={title}
                          tasks={rows.map((r) => byId.get(r.id)!)}
                          workspaceId={access.wedding.id}
                          today={today}
                          assignee={names}
                          assignees={assignees}
                          targets={targetMap}
                          canEdit={canEdit}
                        />
                      );
                      return (
                        <>
                          {shown(head)}
                          {rest.length > 0 && (
                            <details className="group">
                              <summary className="flex min-h-11 cursor-pointer items-center text-label-lg font-semibold text-action-emphasis underline underline-offset-4">
                                <span className="group-open:hidden">Show {rest.length} more</span>
                                <span className="hidden group-open:inline">Show fewer</span>
                              </summary>
                              <div className="mt-2">{shown(rest)}</div>
                            </details>
                          )}
                        </>
                      );
                    })()}
                  </section>
                ),
              )}
              {groups.done.length > 0 && (
                <details className="space-y-3">
                  <summary className="min-h-11 cursor-pointer py-2 font-serif text-headline-sm">
                    Done ({groups.done.length})
                  </summary>
                  <div className="mt-2">
                    <TaskCollection
                      view={view}
                      label="Done"
                      tasks={groups.done.map((d) => byId.get(d.id)!)}
                      workspaceId={access.wedding.id}
                      today={today}
                      assignee={names}
                      assignees={assignees}
                      targets={targetMap}
                      canEdit={canEdit}
                    />
                  </div>
                </details>
              )}
            </>
          )}
          {canEdit && hasTemplate && (
            <div className="space-y-2 border-t border-border-hairline pt-6">
              <p className="text-body-md text-ink-muted">
                Missing a suggested task? This adds only the ones you don&apos;t already have, and
                never brings back one you removed.
              </p>
              <GenerateChecklistForm
                workspaceId={access.wedding.id}
                label="Add any missing suggestions"
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}

const VISIBLE_PER_GROUP = 5;

type TaskProps = {
  task: TaskRecord;
  workspaceId: string;
  today: ReturnType<typeof todayInZone>;
  assignee: Map<string, string>;
  assignees: readonly { userId: string; label: string }[];
  targets: ReadonlyMap<string, LinkTarget>;
  canEdit: boolean;
};

/** The pieces of one task, shared by the list row and the table and grid views. */
function taskParts({ task, workspaceId, today, assignee, assignees, targets, canEdit }: TaskProps) {
  const done = task.status === "done";
  const overdue = isOverdue(task.dueDate, today, done);
  const who = task.assigneeUserId ? assignee.get(task.assigneeUserId) : undefined;
  const toggle = (
    <TaskToggle
      workspaceId={workspaceId}
      taskId={task.id}
      version={task.version}
      title={task.title}
      done={done}
      disabled={!canEdit}
    />
  );
  const title = canEdit ? (
    <TrayButton
      triggerStyle="plain"
      label={task.title}
      ariaLabel={`Edit "${task.title}"`}
      title="Edit task"
      description={
        task.dateKind === "relative"
          ? "This task moves with your wedding date. Choosing a date of your own keeps it there."
          : undefined
      }
    >
      <TaskForm
        action={updateTask}
        assignees={assignees}
        links={linkOptions([...targets.values()], task.link)}
        submitLabel="Save changes"
        pendingLabel="Saving…"
        defaults={{
          title: task.title,
          notes: task.notes ?? "",
          dueDate: task.dueDate ?? "",
          assignee: assignees.some((a) => a.userId === task.assigneeUserId)
            ? (task.assigneeUserId ?? "")
            : "",
          link: task.link ? linkValue(task.link) : "",
        }}
        hidden={{
          workspaceId,
          taskId: task.id,
          version: String(task.version),
        }}
      />
      <div className="border-t border-border-hairline pt-4">
        <ArchiveTaskForm workspaceId={workspaceId} taskId={task.id} version={task.version} />
      </div>
    </TrayButton>
  ) : (
    task.title
  );
  const due = (
    <span
      className={
        overdue ? "inline-flex items-center gap-1.5 font-semibold text-danger" : "text-ink-muted"
      }
    >
      {overdue && <CalendarX aria-hidden="true" className="size-4 shrink-0" />}
      <span>{dueLabel(task.dueDate, today, done)}</span>
    </span>
  );
  const ownDate = task.dateKind !== "relative" && task.dueDate !== null && !done;
  const about = task.link ? linkLabel(targets, task.link) : null;
  const related =
    task.link && about ? (
      about.known && !about.archived ? (
        <Link
          href={linkPath(workspaceId, task.link)}
          className="underline underline-offset-4 hover:text-action-emphasis"
        >
          {about.name}
        </Link>
      ) : (
        <span>{about.archived ? `${about.name} (archived)` : about.name}</span>
      )
    ) : null;
  return {
    done,
    overdue,
    who,
    toggle,
    title,
    due,
    ownDate,
    related,
    aboutName: about?.name ?? null,
  };
}

const SECTION_TONE = {
  overdue: "pending",
  upcoming: "neutral",
  unscheduled: "neutral",
  done: "confirmed",
} as const;

function TaskCollection({
  view,
  label,
  tasks,
  section,
  sorting,
  ...rest
}: Omit<TaskProps, "task"> & {
  view: ListView;
  label: string;
  tasks: TaskRecord[];
  /** Table only: each task's section, shown as its status. */
  section?: ReadonlyMap<string, { key: keyof typeof SECTION_TONE; title: string }>;
  sorting?: CollectionSorting;
}) {
  return (
    <CollectionView
      view={view}
      label={label}
      titleLabel="Task"
      titleStyle="sans"
      headingLevel={3}
      sorting={sorting}
      columns={[
        { key: "due", label: "Due" },
        { key: "owner", label: "Owner" },
        { key: "related", label: "Related to" },
      ]}
      items={tasks.map((task): CollectionItem => {
        const p = taskParts({ task, ...rest });
        const where = section?.get(task.id);
        return {
          key: task.id,
          id: `task-${task.id}`,
          leading: p.toggle,
          title: <span className={cn(p.done && "text-ink-muted line-through")}>{p.title}</span>,
          sortTitle: task.title,
          subtitle: p.ownDate ? "Date set by you" : null,
          status: where ? [{ tone: SECTION_TONE[where.key], label: where.title }] : undefined,
          muted: p.done,
          fields: [
            { key: "due", value: p.due, labelled: false, sort: task.dueDate },
            { key: "owner", icon: UserRound, value: p.who ?? null, sort: p.who ?? null },
            { key: "related", icon: Link2, value: p.related, sort: p.aboutName },
          ],
        };
      })}
    />
  );
}

/** Filter choices: each record that has at least one task, with how many. */
function filterChoices(
  tasks: readonly TaskRecord[],
  targets: ReadonlyMap<string, LinkTarget>,
): LinkOption[] {
  const counts = new Map<string, { link: TaskLink; n: number }>();
  for (const t of tasks) {
    if (!t.link) continue;
    const key = linkValue(t.link);
    const entry = counts.get(key);
    if (entry) entry.n += 1;
    else counts.set(key, { link: t.link, n: 1 });
  }
  const groupFor = { candidate: "Vendors", event: "Events", hotel: "Hotels" } as const;
  return [...counts.entries()]
    .map(([value, { link, n }]): LinkOption => {
      const target = targets.get(value);
      const name = linkLabel(targets, link).name;
      return {
        value,
        label: `${name}${target?.archived ? " (archived)" : ""} (${n})`,
        group: target?.group ?? groupFor[link.kind],
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** The same page and view without the "Related to" filter. */
function withoutAbout(path: string, query: Record<string, string | string[] | undefined>): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (k === "about" || v === undefined) continue;
    for (const x of Array.isArray(v) ? v : [v]) params.append(k, x);
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}
