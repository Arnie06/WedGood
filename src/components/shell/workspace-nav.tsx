"use client";

import {
  CalendarHeart,
  ChevronDown,
  Compass,
  Ellipsis,
  House,
  Send,
  Settings,
  Store,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useState } from "react";
import { BreadcrumbTrail } from "./breadcrumb-trail";
import { cn } from "@/lib/cn";
import {
  navHref,
  workspaceCrumbs,
  workspaceNavLocation,
  type NavGroupKey,
  type NavSection,
  type WorkspaceNavItem,
  type WorkspaceNavItems,
} from "./nav-groups";

const icons: Record<NavGroupKey, LucideIcon> = {
  home: House,
  discover: Compass,
  plan: CalendarHeart,
  guests: Users,
  more: Ellipsis,
  vendors: Store,
  money: Wallet,
  share: Send,
  settings: Settings,
};

type NavProps = {
  basePath: string;
  items: WorkspaceNavItems;
  sections: readonly NavSection[];
};

function useLocation({ basePath, items, sections }: NavProps) {
  const pathname = usePathname();
  const path = pathname === basePath ? "" : pathname.slice(basePath.length + 1);
  const location = workspaceNavLocation(path, items, sections);
  return { path, group: location?.group, item: location?.item };
}

function SubpageLinks({
  items,
  basePath,
  activeItem,
  path,
}: {
  items: readonly WorkspaceNavItem[];
  basePath: string;
  activeItem?: WorkspaceNavItem | undefined;
  path: string;
}) {
  return items.map((item) => (
    <li key={item.path}>
      <Link
        href={`${basePath}/${item.path}`}
        aria-current={
          item.path === path ? "page" : activeItem?.path === item.path ? "location" : undefined
        }
        className={cn(
          "flex min-h-11 items-center rounded-control px-3 py-1 text-body-sm font-semibold",
          activeItem?.path === item.path
            ? "bg-nav-selected-bg text-nav-selected"
            : "text-ink-muted hover:bg-surface-muted hover:text-ink",
        )}
      >
        {item.label}
      </Link>
    </li>
  ));
}

/** Desktop sidebar navigation (≥1024px). */
export function SidebarNav({ basePath, items, sections }: NavProps) {
  const { group: activeGroup, path, item } = useLocation({ basePath, items, sections });
  const id = useId();
  const [disclosure, setDisclosure] = useState<{
    path: string;
    group: NavGroupKey;
    open: boolean;
  }>();
  const expandedGroup =
    disclosure?.path === path ? (disclosure.open ? disclosure.group : undefined) : activeGroup?.key;
  return (
    <nav aria-label="Workspace" className="mt-6 min-h-0 overflow-y-auto pb-2">
      <ul className="space-y-1">
        {sections.map((group) => {
          const Icon = icons[group.key];
          const active = group.key === activeGroup?.key;
          const pages = items[group.key] ?? [];
          const open = expandedGroup === group.key;
          const idForGroup = `${id}-${group.key}`;
          return (
            <li key={group.key}>
              <div
                className={cn(
                  "flex min-h-11 items-stretch rounded-control",
                  active
                    ? "bg-nav-selected-bg text-nav-selected"
                    : "text-ink-muted hover:bg-surface-muted hover:text-ink",
                )}
              >
                <Link
                  href={navHref(basePath, group)}
                  aria-current={active ? (path === group.segment ? "page" : "location") : undefined}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-control px-3 text-label-lg font-semibold"
                >
                  <Icon aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.5} />
                  {group.label}
                </Link>
                {pages.length > 0 && (
                  <button
                    type="button"
                    aria-label={`${group.label} pages`}
                    aria-expanded={open}
                    aria-controls={idForGroup}
                    className="grid min-h-11 w-11 shrink-0 place-items-center rounded-control hover:bg-surface-sunken"
                    onClick={() => setDisclosure({ path, group: group.key, open: !open })}
                  >
                    <ChevronDown
                      aria-hidden="true"
                      className={cn("size-4", !open && "-rotate-90")}
                    />
                  </button>
                )}
              </div>
              {pages.length > 0 && (
                <ul
                  id={idForGroup}
                  hidden={!open}
                  className="mt-1 ml-4 max-h-48 space-y-0.5 overflow-y-auto border-l border-border-hairline py-0.5 pr-1 pl-3"
                >
                  <SubpageLinks items={pages} basePath={basePath} activeItem={item} path={path} />
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Mobile and tablet bottom navigation (<1024px). */
export function BottomNav({ basePath, items, sections, phases }: NavProps & { phases: boolean }) {
  const { group: activeGroup, path } = useLocation({ basePath, items, sections });
  const destinations = phases
    ? sections.filter(({ key }) => key !== "home" && key !== "settings")
    : sections;
  return (
    <nav
      aria-label="Workspace"
      className="glass fixed inset-x-0 bottom-0 z-30 border-t border-border-hairline pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul className="mx-auto grid max-w-xl grid-cols-5">
        {destinations.map((group) => {
          const Icon = icons[group.key];
          const active = group.key === activeGroup?.key;
          return (
            <li key={group.key}>
              <Link
                href={navHref(basePath, group)}
                aria-current={active ? (path === group.segment ? "page" : "location") : undefined}
                className={cn(
                  "relative flex min-h-16 flex-col items-center justify-center gap-1 text-label-md font-semibold tracking-normal",
                  active ? "text-nav-selected" : "text-ink-muted hover:text-ink",
                )}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-nav-selected"
                  />
                )}
                <span
                  className={cn(
                    "flex h-7 w-11 items-center justify-center rounded-full",
                    active && "bg-nav-selected-bg",
                  )}
                >
                  <Icon aria-hidden="true" className="size-5" strokeWidth={1.5} />
                </span>
                {group.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function WorkspaceNavigation({ basePath, items, sections }: NavProps) {
  const { path, group, item } = useLocation({ basePath, items, sections });
  const crumbs = workspaceCrumbs(path, items, sections);
  const subpages = group ? items[group.key] : undefined;
  if (crumbs.length === 0) return null;
  const hasNamedBreadcrumbs = /^discover\/[0-9a-f-]{36}(?:\/quotes\/[0-9a-f-]{36})?$/i.test(path);
  return (
    <div className={cn("mb-5 space-y-2", hasNamedBreadcrumbs && "lg:hidden")}>
      {!hasNamedBreadcrumbs && <BreadcrumbTrail basePath={basePath} crumbs={crumbs} />}
      {group && !!subpages?.length && (
        <details key={path} className="lg:hidden">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-control border border-border-control bg-surface px-3 text-body-sm font-semibold [&::-webkit-details-marker]:hidden">
            {group.label} pages
            <ChevronDown aria-hidden="true" className="size-4" />
          </summary>
          <nav
            aria-label={`${group.label} pages`}
            className="mt-1 rounded-control border border-border-hairline bg-surface p-1"
          >
            <ul className="grid gap-1 sm:grid-cols-2">
              <SubpageLinks items={subpages} basePath={basePath} activeItem={item} path={path} />
            </ul>
          </nav>
        </details>
      )}
    </div>
  );
}
