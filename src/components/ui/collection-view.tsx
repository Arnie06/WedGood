import { ArrowDown, ArrowUp, ChevronsUpDown, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import type { ListView } from "@/domain/display/view";
import { cn } from "@/lib/cn";
import {
  DIR_PARAM,
  nextSort,
  parseSort,
  SORT_PARAM,
  sortRows,
  type SortState,
  type SortValue,
} from "@/domain/display/sort";

export type CollectionColumn = {
  key: string;
  label: string;
  /** Right-align numbers in the table. */
  numeric?: boolean | undefined;
  /** Let long text wrap in the table; other cells stay on one line. */
  wrap?: boolean | undefined;
  /** Set false for a column that should never offer sorting. */
  sortable?: boolean | undefined;
};

export type CollectionField = {
  /** Matches a column key; fields without a column are left out of the table. */
  key: string;
  value: ReactNode;
  /** In the list and grid, an icon stands in for the label (the label is still spoken). */
  icon?: LucideIcon | undefined;
  /** Show the column label beside the value in the list and grid (default true). */
  labelled?: boolean | undefined;
  /** What the table sorts by when the value is not plain text or a number. */
  sort?: SortValue;
  /** Detail for comparing in the table, left out of the shorter list and grid. */
  tableOnly?: boolean | undefined;
  /** A shorter form for the table cell, such as "Dec 26, 2027" for a long date. */
  tableValue?: ReactNode | undefined;
  testId?: string | undefined;
};

export type CollectionStatus = { tone: BadgeTone; label: string };

export type CollectionItem = {
  key: string;
  /** DOM id, for links that jump to one record. */
  id?: string | undefined;
  /** The record's name. With `href` it becomes the link, styled for each view. */
  title: ReactNode;
  /** What the table sorts the name column by, when the title is not plain text. */
  sortTitle?: string | undefined;
  href?: string | undefined;
  /** Before the title in every view, such as a done checkbox. */
  leading?: ReactNode | undefined;
  /** List only: a date tile, initials or thumbnail at the start of the row. */
  visual?: ReactNode | undefined;
  /** Shown as pills in the list and grid and as a coloured dot with text in the table. */
  status?: readonly CollectionStatus[] | undefined;
  /** A quiet line under the title, such as the kind of event. */
  subtitle?: ReactNode | undefined;
  /** Grid only: a photo across the top of the card. */
  media?: ReactNode | undefined;
  fields: CollectionField[];
  /** Extra content under the fields, such as a breakdown. */
  details?: ReactNode | undefined;
  actions?: ReactNode | undefined;
  /** Table only: fewer, smaller actions, since the whole row already opens the record. */
  tableActions?: ReactNode | undefined;
  testId?: string | undefined;
  muted?: boolean | undefined;
};

export type CollectionGroup = {
  key: string;
  heading: ReactNode;
  /** The group's name as text: the table shows it in its own column (see `groupLabel`). */
  label?: string | undefined;
  items: CollectionItem[];
};

/** Turns on sortable column headers in the Table view; links keep the page's other params. */
export type CollectionSorting = {
  path: string;
  query: Readonly<Record<string, string | readonly string[] | undefined>>;
};

const DOT: Record<BadgeTone, string> = {
  confirmed: "bg-action-secondary",
  pending: "bg-action-emphasis",
  ceremony: "bg-accent-gold",
  info: "bg-status-info-fg",
  danger: "bg-danger",
  neutral: "bg-ink-muted/50",
};

/**
 * One set of records shown as a table, a list or a grid of cards (Table, List, Grid). Every view
 * shows the same facts and actions, so switching never hides anything, but each has its own job:
 *
 * - Table: dense rows and columns for comparing many records. Compact type, uppercase column
 *   headers, a coloured dot for status, numbers right-aligned. Scrolls sideways inside its own
 *   frame on a narrow screen, with the name column pinned.
 * - List: one record per row, read top to bottom. A date tile or initials, the name in the serif,
 *   a short line of facts with icons, status pills on the right. The whole row opens the record.
 * - Grid: a card per record.
 */
export function CollectionView({
  view,
  label,
  titleLabel,
  columns,
  items,
  groups,
  headingLevel = 2,
  testId,
  gridClassName,
  titleStyle = "serif",
  sorting,
  groupLabel,
  totals,
}: {
  view: ListView;
  /** Names the table, list or grid for screen readers, such as "Events". */
  label: string;
  /** Header of the first table column, such as "Event". */
  titleLabel: string;
  columns: readonly CollectionColumn[];
  items?: readonly CollectionItem[];
  /** Records under group headings (households, for example) instead of one flat set. */
  groups?: readonly CollectionGroup[];
  /** Level of each record's heading, or of each group's heading when there are groups. */
  headingLevel?: 2 | 3 | 4;
  testId?: string;
  gridClassName?: string;
  /** List rows: the serif suits a few records; long lists (guests, tasks) read better in sans. */
  titleStyle?: "serif" | "sans";
  /** Sortable column headers in the table. */
  sorting?: CollectionSorting | undefined;
  /** With groups: the table lists every record in one sortable run, with this column instead. */
  groupLabel?: string | undefined;
  /** A last table row adding up number columns, keyed by column. */
  totals?: Readonly<Record<string, ReactNode>> | undefined;
}) {
  const sets: readonly CollectionGroup[] = groups ?? [
    { key: "all", heading: null, items: [...(items ?? [])] },
  ];
  // Groups (households, say) head their records, so the records sit one level below them.
  const GroupHeading = `h${headingLevel}` as "h2" | "h3" | "h4";
  const Heading = `h${groups ? headingLevel + 1 : headingLevel}` as "h2" | "h3" | "h4" | "h5";

  if (view === "table") {
    return (
      <CollectionTable
        label={label}
        titleLabel={titleLabel}
        columns={columns}
        sets={sets}
        testId={testId}
        sorting={sorting}
        groupLabel={groups ? groupLabel : undefined}
        totals={totals}
      />
    );
  }

  const labels = new Map(columns.map((c) => [c.key, c.label]));

  if (view === "list") {
    return (
      <div data-testid={testId} data-view="list" aria-label={label} role="group">
        {sets.map((group) => (
          <div key={group.key} className="mt-6 first:mt-0">
            {group.heading && (
              <GroupHeading className="mb-2 px-1 text-label-md font-semibold uppercase wrap-anywhere text-ink-muted">
                {group.heading}
              </GroupHeading>
            )}
            <ul className="record-list">
              {group.items.map((item) => (
                <li
                  key={item.key}
                  id={item.id}
                  data-testid={item.testId}
                  className={cn(
                    "relative flex min-w-0 scroll-mt-24 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 compact:py-2",
                    item.href && "transition-colors hover:bg-surface-sunken/60",
                    item.muted && "text-ink-muted",
                  )}
                >
                  <div className="flex min-w-0 flex-1 basis-64 items-center gap-3 sm:gap-4">
                    {item.leading && <div className="relative z-10 shrink-0">{item.leading}</div>}
                    {item.visual && <div className="shrink-0">{item.visual}</div>}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <Heading
                        className={cn(
                          "wrap-anywhere text-ink",
                          titleStyle === "serif"
                            ? "font-serif text-headline-sm"
                            : "text-body-lg font-semibold",
                        )}
                      >
                        {item.href ? (
                          <Link
                            href={item.href}
                            className="-my-2 inline-block rounded-hairline py-2 decoration-action-emphasis decoration-1 underline-offset-4 after:absolute after:inset-0 hover:underline focus-visible:underline"
                          >
                            {item.title}
                          </Link>
                        ) : (
                          item.title
                        )}
                      </Heading>
                      {item.subtitle && (
                        <p className="text-body-sm text-ink-muted">{item.subtitle}</p>
                      )}
                      <Facts item={item} labels={labels} />
                      {item.details && (
                        <div className="relative z-10 pt-1 text-body-sm">{item.details}</div>
                      )}
                    </div>
                  </div>
                  {((item.status && item.status.length > 0) || item.actions) && (
                    <div className="relative z-10 flex flex-wrap items-center gap-x-3 gap-y-1 sm:justify-end">
                      <StatusPills status={item.status} />
                      {item.actions}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div data-testid={testId} data-view="grid" aria-label={label} role="group">
      {sets.map((group) => (
        <div key={group.key} className="mt-6 first:mt-0">
          {group.heading && (
            <GroupHeading className="mb-2 px-1 text-label-md font-semibold uppercase wrap-anywhere text-ink-muted">
              {group.heading}
            </GroupHeading>
          )}
          <ul className={cn("grid gap-4 sm:grid-cols-2 xl:grid-cols-3", gridClassName)}>
            {group.items.map((item) => (
              <li
                key={item.key}
                id={item.id}
                data-testid={item.testId}
                className={cn(
                  "relative flex min-w-0 scroll-mt-24 flex-col overflow-hidden rounded-card border border-border-hairline bg-surface shadow-ambient-sm",
                  item.href && "transition-colors hover:border-border-control",
                  item.muted && "text-ink-muted",
                )}
              >
                {item.media}
                <div className="flex flex-1 flex-col gap-3 p-5 compact:p-4">
                  <div className="flex items-start gap-2">
                    {item.leading && <div className="relative z-10 shrink-0">{item.leading}</div>}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <Heading className="min-w-0 font-serif text-headline-sm wrap-anywhere text-ink">
                          {item.href ? (
                            <Link
                              href={item.href}
                              className="-my-2 inline-block rounded-hairline py-2 decoration-action-emphasis decoration-1 underline-offset-4 after:absolute after:inset-0 hover:underline focus-visible:underline"
                            >
                              {item.title}
                            </Link>
                          ) : (
                            item.title
                          )}
                        </Heading>
                        <StatusPills status={item.status} />
                      </div>
                      {item.subtitle && (
                        <p className="text-body-md text-ink-muted">{item.subtitle}</p>
                      )}
                    </div>
                  </div>
                  <Fields item={item} labels={labels} />
                  {item.details && <div className="relative z-10">{item.details}</div>}
                  {item.actions && (
                    <div className="relative z-10 mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 pt-1">
                      {item.actions}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

const primitive = (v: ReactNode): SortValue =>
  typeof v === "string" || typeof v === "number"
    ? v
    : v === null || v === undefined
      ? null
      : undefined;

function withParams(
  path: string,
  query: CollectionSorting["query"],
  set: Readonly<Record<string, string | null>>,
): string {
  const next = new URLSearchParams();
  for (const [key, raw] of Object.entries(query)) {
    const value = typeof raw === "string" ? raw : raw?.[0];
    if (value && !(key in set)) next.set(key, value);
  }
  for (const [key, value] of Object.entries(set)) if (value) next.set(key, value);
  const qs = next.toString();
  return qs ? `${path}?${qs}` : path;
}

type Row = { item: CollectionItem; group: CollectionGroup };

/**
 * The Table view: one run of rows with sortable column headers (`?sort=&dir=`), cells on one line,
 * a header that stays in view while a long table scrolls (wide screens), the name column pinned
 * when it scrolls sideways (phones), and the whole row opening the record (wider screens).
 */
function CollectionTable({
  label,
  titleLabel,
  columns,
  sets,
  testId,
  sorting,
  groupLabel,
  totals,
}: {
  label: string;
  titleLabel: string;
  columns: readonly CollectionColumn[];
  sets: readonly CollectionGroup[];
  testId: string | undefined;
  sorting: CollectionSorting | undefined;
  groupLabel: string | undefined;
  totals: Readonly<Record<string, ReactNode>> | undefined;
}) {
  const rows: Row[] = sets.flatMap((group) => group.items.map((item) => ({ item, group })));
  const hasStatus = rows.some((r) => r.item.status && r.item.status.length > 0);
  const actionsOf = (item: CollectionItem) =>
    item.tableActions !== undefined ? item.tableActions : item.actions;
  const hasActions = rows.some((r) => actionsOf(r.item));
  const flatGroups = groupLabel !== undefined;

  // Each sortable column and how to read a row's value for it.
  const readers = new Map<string, (r: Row) => SortValue>();
  const titleOf = (r: Row) =>
    r.item.sortTitle ?? (typeof r.item.title === "string" ? r.item.title : undefined);
  if (rows.every((r) => titleOf(r) !== undefined)) readers.set("title", titleOf);
  if (flatGroups) readers.set("group", (r) => r.group.label ?? null);
  if (hasStatus) readers.set("status", (r) => r.item.status?.[0]?.label ?? null);
  for (const c of columns) {
    if (c.sortable === false) continue;
    const read = (r: Row) => {
      const f = r.item.fields.find((x) => x.key === c.key);
      return f === undefined ? null : f.sort !== undefined ? f.sort : primitive(f.value);
    };
    if (rows.every((r) => read(r) !== undefined)) readers.set(c.key, read);
  }
  const sort: SortState = sorting ? parseSort(sorting.query, new Set(readers.keys())) : null;
  const ordered = sort ? sortRows(rows, readers.get(sort.key)!, sort.dir) : rows;
  // Bands only make sense in the page's own order; sorted or flattened, the group is a column.
  const bands = !sort && !flatGroups && sets.some((g) => g.heading);

  const head = "px-3 text-label-sm font-semibold uppercase text-ink-muted";
  const sticky = "lg:sticky lg:top-0 lg:z-[2] bg-surface";
  const span =
    1 + (flatGroups ? 1 : 0) + (hasStatus ? 1 : 0) + columns.length + (hasActions ? 1 : 0);
  const headerLabels: Record<string, string> = {
    title: titleLabel,
    group: groupLabel ?? "",
    status: "Status",
    ...Object.fromEntries(columns.map((c) => [c.key, c.label])),
  };

  const headerCell = ({
    k,
    children,
    className,
    numeric,
  }: {
    k: string;
    children: ReactNode;
    className?: string;
    numeric?: boolean | undefined;
  }) => {
    const on = sort?.key === k;
    const canSort = sorting !== undefined && readers.has(k);
    const next = nextSort(sort, k);
    const Icon = on ? (sort.dir === "asc" ? ArrowUp : ArrowDown) : ChevronsUpDown;
    return (
      <th
        key={k}
        scope="col"
        aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
        className={cn(head, sticky, numeric && "text-right", !canSort && "py-2.5", className)}
      >
        {canSort ? (
          <Link
            href={withParams(sorting.path, sorting.query, {
              [SORT_PARAM]: next.key,
              [DIR_PARAM]: next.dir,
            })}
            scroll={false}
            className={cn(
              "inline-flex min-h-11 items-center gap-1 rounded-hairline whitespace-nowrap uppercase hover:text-ink",
              on && "text-ink",
              numeric && "flex-row-reverse",
            )}
          >
            {children}
            <Icon aria-hidden="true" className={cn("size-3.5", !on && "opacity-50")} />
          </Link>
        ) : (
          children
        )}
      </th>
    );
  };

  return (
    <div className="space-y-2" data-testid={testId} data-view="table">
      {sort && sorting && (
        <p
          className="flex flex-wrap items-center gap-x-3 text-body-sm text-ink-muted"
          role="status"
        >
          <span>
            Sorted by {headerLabels[sort.key]}, {sort.dir === "asc" ? "ascending" : "descending"}
          </span>
          <Link
            href={withParams(sorting.path, sorting.query, {
              [SORT_PARAM]: null,
              [DIR_PARAM]: null,
            })}
            scroll={false}
            className="inline-flex min-h-11 items-center font-semibold text-action-emphasis underline underline-offset-4"
          >
            Clear sort
          </Link>
        </p>
      )}
      <div
        role="region"
        aria-label={`${label} table`}
        tabIndex={0}
        className="relative overflow-x-auto rounded-card border border-border-hairline bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus lg:max-h-[75vh] lg:overflow-y-auto"
      >
        <table className="w-full border-collapse text-left text-body-sm">
          <caption className="sr-only">{label}</caption>
          <thead>
            <tr className="border-b-2 border-border-control">
              {headerCell({
                k: "title",
                className: "max-lg:sticky max-lg:left-0 max-lg:z-[2] pl-4",
                children: titleLabel,
              })}
              {flatGroups && headerCell({ k: "group", children: groupLabel })}
              {hasStatus && headerCell({ k: "status", children: "Status" })}
              {columns.map((c) => headerCell({ k: c.key, numeric: c.numeric, children: c.label }))}
              {hasActions && (
                <th scope="col" className={cn(head, sticky, "py-2.5")}>
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {ordered.map((r, i) => {
              const { item, group } = r;
              const byKey = new Map(item.fields.map((f) => [f.key, f]));
              const band = bands && group.heading && ordered[i - 1]?.group !== group;
              return (
                <Fragment key={item.key}>
                  {band && (
                    <tr className="border-t border-border-hairline">
                      <th
                        scope="colgroup"
                        colSpan={span}
                        className="bg-surface-sunken px-4 py-1.5 text-left text-label-md font-semibold wrap-anywhere text-ink-muted"
                      >
                        {group.heading}
                      </th>
                    </tr>
                  )}
                  <tr
                    id={item.id}
                    data-testid={item.testId}
                    className={cn(
                      "group scroll-mt-24 border-t border-border-hairline hover:bg-surface-sunken sm:relative",
                      item.muted && "text-ink-muted",
                    )}
                  >
                    <th
                      scope="row"
                      className="sticky left-0 z-[1] bg-surface py-1 pr-3 pl-4 text-left align-middle font-normal group-hover:bg-surface-sunken sm:static"
                    >
                      <div className="flex min-w-36 items-center gap-2">
                        {item.leading && <div className="relative z-10">{item.leading}</div>}
                        <div className="min-w-0">
                          <div className="text-body-sm font-semibold wrap-anywhere [&_button]:text-body-sm [&_button]:font-semibold">
                            {item.href ? (
                              <Link
                                href={item.href}
                                className="inline-flex min-h-11 items-center rounded-hairline text-action-emphasis decoration-1 underline-offset-4 group-hover:underline focus-visible:underline sm:after:absolute sm:after:inset-0"
                              >
                                {item.title}
                              </Link>
                            ) : (
                              item.title
                            )}
                          </div>
                          {item.subtitle && (
                            <div className="-mt-1.5 pb-1 text-label-md text-ink-muted">
                              {item.subtitle}
                            </div>
                          )}
                          {item.details && (
                            <div className="relative z-10 pb-1.5">{item.details}</div>
                          )}
                        </div>
                      </div>
                    </th>
                    {flatGroups && (
                      <td className="px-3 py-1 align-middle whitespace-nowrap text-ink-muted">
                        {group.label ?? "—"}
                      </td>
                    )}
                    {hasStatus && (
                      <td className="px-3 py-1 align-middle">
                        <StatusDots status={item.status} />
                      </td>
                    )}
                    {columns.map((c) => {
                      const f = byKey.get(c.key);
                      const empty = f === undefined || f.value === null || f.value === "";
                      return (
                        <td
                          key={c.key}
                          data-testid={f?.testId}
                          className={cn(
                            "px-3 py-1 align-middle",
                            c.wrap ? "min-w-48 wrap-anywhere" : "whitespace-nowrap",
                            c.numeric && "text-right tabular-nums",
                          )}
                        >
                          {empty ? (
                            <span className="text-ink-muted">—</span>
                          ) : f.tableValue !== undefined ? (
                            f.tableValue
                          ) : (
                            f.value
                          )}
                        </td>
                      );
                    })}
                    {hasActions && (
                      <td className="relative z-10 px-3 py-0.5 align-middle">
                        <div className="flex items-center justify-end gap-x-1 whitespace-nowrap">
                          {actionsOf(item)}
                        </div>
                      </td>
                    )}
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
          {totals && (
            <tfoot>
              <tr className="border-t-2 border-border-control font-semibold">
                <th scope="row" className="py-2.5 pr-3 pl-4 text-left">
                  Total
                </th>
                {flatGroups && <td />}
                {hasStatus && <td />}
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={cn(
                      "px-3 py-2.5 whitespace-nowrap",
                      c.numeric && "text-right tabular-nums",
                    )}
                  >
                    {totals[c.key]}
                  </td>
                ))}
                {hasActions && <td />}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

function StatusPills({ status }: { status: readonly CollectionStatus[] | undefined }) {
  if (!status || status.length === 0) return null;
  return (
    <>
      {status.map((s) => (
        <Badge key={s.label} tone={s.tone}>
          {s.label}
        </Badge>
      ))}
    </>
  );
}

/** Status as a dot and plain words, so a column of them reads as data rather than decoration. */
function StatusDots({ status }: { status: readonly CollectionStatus[] | undefined }) {
  if (!status || status.length === 0) return <span className="text-ink-muted">—</span>;
  return (
    <ul className="space-y-0.5">
      {status.map((s) => (
        <li key={s.label} className="flex items-center gap-2 whitespace-nowrap">
          <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", DOT[s.tone])} />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

const shownFields = (item: CollectionItem) =>
  item.fields.filter(
    (f) => !f.tableOnly && f.value !== null && f.value !== undefined && f.value !== "",
  );

/** The list's one line of facts: an icon or a quiet label before each value, no colons. */
function Facts({ item, labels }: { item: CollectionItem; labels: ReadonlyMap<string, string> }) {
  const shown = shownFields(item);
  if (shown.length === 0) return null;
  return (
    <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-body-sm">
      {shown.map((f) => {
        const name = labels.get(f.key);
        const Icon = f.icon;
        const visible = !Icon && f.labelled !== false && name;
        return (
          <div
            key={f.key}
            className="flex min-w-0 items-center gap-1.5 wrap-anywhere"
            data-testid={f.testId}
          >
            {Icon && <Icon aria-hidden="true" className="size-4 shrink-0 text-ink-muted" />}
            {name && <dt className={visible ? "text-ink-muted" : "sr-only"}>{name}</dt>}
            <dd className="min-w-0">{f.value}</dd>
          </div>
        );
      })}
    </dl>
  );
}

/** The card's facts, one per line. */
function Fields({ item, labels }: { item: CollectionItem; labels: ReadonlyMap<string, string> }) {
  const shown = shownFields(item);
  if (shown.length === 0) return null;
  return (
    <dl className="space-y-1.5 text-body-sm">
      {shown.map((f) => {
        const name = labels.get(f.key);
        const Icon = f.icon;
        const visible = !Icon && f.labelled !== false && name;
        return (
          <div
            key={f.key}
            className="flex min-w-0 items-start gap-1.5 wrap-anywhere"
            data-testid={f.testId}
          >
            {Icon && <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ink-muted" />}
            {name && <dt className={visible ? "shrink-0 text-ink-muted" : "sr-only"}>{name}:</dt>}
            <dd className="min-w-0">{f.value}</dd>
          </div>
        );
      })}
    </dl>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A small calendar tile for a date-only value ("Jun / 12"), or "TBD" when there is none. */
export function DateTile({ localDate }: { localDate: string | null }) {
  const m = localDate?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const month = m ? MONTHS[Number(m[2]) - 1] : null;
  return (
    <span
      aria-hidden="true"
      className="flex size-12 flex-col items-center justify-center rounded-control border border-border-hairline bg-surface-sunken leading-none"
    >
      {m && month ? (
        <>
          <span className="text-label-sm font-semibold text-action-emphasis uppercase">
            {month}
          </span>
          <span className="mt-0.5 font-serif text-headline-sm leading-none text-ink">
            {Number(m[3])}
          </span>
        </>
      ) : (
        <span className="text-label-sm font-semibold text-ink-muted">TBD</span>
      )}
    </span>
  );
}

/** A circle with someone's initials, for people in a list. */
export function Initials({ name }: { name: string }) {
  const letters = name
    .split(/\s+/)
    .filter((w) => /^\p{L}/u.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return (
    <span
      aria-hidden="true"
      className="flex size-10 items-center justify-center rounded-full bg-action-secondary-subtle text-label-lg font-semibold text-action-secondary"
    >
      {letters || "•"}
    </span>
  );
}

/** A small square icon tile, for records with no date or person, such as packages. */
export function IconTile({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span aria-hidden="true" className="flex size-10 items-center justify-center text-ink-muted">
      <Icon className="size-5" />
    </span>
  );
}
