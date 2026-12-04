import { LayoutGrid, List, Table } from "lucide-react";
import Link from "next/link";
import { LIST_VIEWS, LIST_VIEW_LABELS, viewHref, type ListView } from "@/domain/display/view";
import { cn } from "@/lib/cn";

const ICONS: Record<ListView, typeof List> = { table: Table, list: List, grid: LayoutGrid };

/**
 * Table, List and Grid, always in that order. Plain links, so the switch works before scripts load
 * and the URL can be shared. Other query values (filters, tabs) are kept.
 */
export function ViewToggle({
  label,
  path,
  query,
  view,
  className,
}: {
  /** What is being shown, such as "Guest list view". */
  label: string;
  path: string;
  query: Readonly<Record<string, string | readonly string[] | undefined>>;
  view: ListView;
  className?: string;
}) {
  return (
    <nav aria-label={label} className={cn("flex", className)} data-testid="view-toggle">
      <ul className="inline-flex rounded-control border border-border-control">
        {LIST_VIEWS.map((v, i) => {
          const on = v === view;
          const Icon = ICONS[v];
          return (
            <li key={v} className="flex">
              <Link
                href={viewHref(path, query, v)}
                scroll={false}
                aria-current={on ? "page" : undefined}
                title={LIST_VIEW_LABELS[v]}
                className={cn(
                  "inline-flex min-h-11 min-w-11 items-center justify-center px-3 text-label-lg font-semibold",
                  i === 0 && "rounded-l-control",
                  i === LIST_VIEWS.length - 1 && "rounded-r-control",
                  on
                    ? "bg-action-secondary text-on-action-secondary"
                    : "text-action-secondary hover:bg-action-secondary-subtle",
                )}
              >
                <Icon aria-hidden="true" className="size-5 shrink-0" />
                <span className="sr-only">{LIST_VIEW_LABELS[v]}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
