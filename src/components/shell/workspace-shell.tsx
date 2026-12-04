import type { ReactNode } from "react";
import { House, Settings } from "lucide-react";
import Link from "next/link";
import { navGroups, workspaceSections, type WorkspaceNavItems } from "./nav-groups";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Hallmark } from "./hallmark";
import { BottomNav, SidebarNav, WorkspaceNavigation } from "./workspace-nav";

/**
 * Authenticated-workspace chrome: masthead, desktop sidebar (≥1024px) and
 * mobile/tablet bottom navigation. `notice` renders above page content (used
 * for the sample-data label in the preview).
 */
export function WorkspaceShell({
  basePath,
  navItems,
  workspaceName,
  badge,
  headerAction,
  notice,
  sidebarFooter,
  floatingAction,
  children,
}: {
  basePath: string;
  navItems?: WorkspaceNavItems;
  workspaceName: string;
  badge?: ReactNode;
  headerAction?: ReactNode;
  notice?: ReactNode;
  sidebarFooter?: ReactNode;
  /**
   * A button fixed to the bottom-right corner (quick add). The page keeps extra room at the bottom
   * so it never covers the last content, and `data-fab` lets sticky bars leave space for it.
   */
  floatingAction?: ReactNode;
  children: ReactNode;
}) {
  const phases = navItems !== undefined;
  const navigation = {
    basePath,
    items: navItems ?? {},
    sections: phases
      ? workspaceSections.filter(
          (section) => section.key !== "settings" || navItems.settings?.length,
        )
      : navGroups,
  };
  return (
    <div
      data-fab={floatingAction ? "" : undefined}
      className="min-h-dvh lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] xl:grid-cols-[15rem_minmax(0,1fr)]"
    >
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-border-hairline bg-surface px-4 py-6 xl:px-5 lg:flex">
        <Hallmark />
        <SidebarNav {...navigation} />
        {sidebarFooter && <div className="mt-auto shrink-0 pt-3">{sidebarFooter}</div>}
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="glass sticky top-0 z-20 border-b border-border-hairline">
          <div className="flex min-h-16 items-center justify-between gap-3 px-margin-mobile md:px-8 lg:px-12">
            <div className="flex min-w-0 items-center gap-3">
              {phases ? (
                <Link
                  href={basePath}
                  aria-label="Home"
                  className="grid size-11 shrink-0 place-items-center rounded-control border border-border-control text-ink hover:bg-surface-sunken lg:hidden"
                >
                  <House aria-hidden="true" className="size-5" strokeWidth={1.5} />
                </Link>
              ) : (
                <span className="shrink-0 lg:hidden">
                  <Hallmark compact />
                </span>
              )}
              <div className="min-w-0">
                <p className="truncate font-serif text-headline-sm text-ink">{workspaceName}</p>
                {badge && <div className="sm:hidden">{badge}</div>}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <ThemeToggle />
              {phases && !!navItems.settings?.length && (
                <Link
                  href={`${basePath}/settings`}
                  aria-label="Settings"
                  className="grid size-11 shrink-0 place-items-center rounded-control border border-border-control text-ink hover:bg-surface-sunken lg:hidden"
                >
                  <Settings aria-hidden="true" className="size-5" strokeWidth={1.5} />
                </Link>
              )}
              {headerAction}
              {badge && <div className="hidden sm:block">{badge}</div>}
            </div>
          </div>
        </header>

        {notice}

        <main
          id="main"
          tabIndex={-1}
          className={
            floatingAction
              ? "flex-1 px-margin-mobile pt-6 pb-40 md:px-8 lg:px-12 lg:pb-28"
              : "flex-1 px-margin-mobile pt-6 pb-32 md:px-8 lg:px-12 lg:pb-16"
          }
        >
          <div className="mx-auto w-full max-w-6xl">
            <WorkspaceNavigation {...navigation} />
            {children}
          </div>
        </main>
      </div>

      {floatingAction}
      <BottomNav {...navigation} phases={phases} />
    </div>
  );
}
