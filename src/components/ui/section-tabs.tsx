import Link from "next/link";
import { cn } from "@/lib/cn";

export type SectionTab = { id: string; label: string };

/**
 * Picks the tab named by `?tab=`, falling back to the first one when the value is missing or unknown
 * (a stale link, or a tab this person cannot see).
 */
export function resolveTab(param: string | string[] | undefined, tabs: readonly SectionTab[]) {
  const wanted = Array.isArray(param) ? param[0] : param;
  return tabs.find((t) => t.id === wanted)?.id ?? tabs[0]?.id ?? "";
}

/**
 * Tabs for one page whose sections each show on their own, like the event tabs. They are links, not
 * an ARIA tablist: choosing one reloads the page with `?tab=`, so the URL can be shared and the back
 * button works. The first tab is the default and has no `?tab=`. Other query values in `keep` (such
 * as a view switch) are carried across. The row wraps on a 320px screen instead of scrolling.
 */
export function SectionTabs({
  label,
  basePath,
  tabs,
  active,
  keep,
  className,
}: {
  label: string;
  basePath: string;
  tabs: readonly SectionTab[];
  active: string;
  keep?: Record<string, string | undefined>;
  className?: string;
}) {
  const hrefFor = (id: string) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(keep ?? {})) if (value) query.set(key, value);
    if (id !== tabs[0]?.id) query.set("tab", id);
    const qs = query.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };
  return (
    <nav aria-label={label} data-testid="section-tabs" className={className}>
      <ul className="flex flex-wrap gap-x-1 border-b border-border-hairline">
        {tabs.map((tab) => {
          const current = tab.id === active;
          return (
            <li key={tab.id}>
              <Link
                href={hrefFor(tab.id)}
                scroll={false}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "-mb-px inline-flex min-h-12 items-center border-b-2 px-3 text-label-lg font-semibold",
                  current
                    ? "border-action-emphasis text-action-emphasis"
                    : "border-transparent text-ink-muted hover:border-border-control hover:text-ink",
                )}
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
