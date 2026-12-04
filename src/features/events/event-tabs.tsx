"use client";

import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { cn } from "@/lib/cn";
import type { EventTab } from "./event-tab-list";

function useActiveSegment(): string {
  return useSelectedLayoutSegment() ?? "";
}

const hrefFor = (eventPath: string, segment: string) =>
  segment ? `${eventPath}/${segment}` : eventPath;

/**
 * Links, not an ARIA tablist: each section is its own page, so the current one is marked with
 * aria-current and the browser's own history and focus behaviour apply. The row wraps on a 320px
 * screen rather than hiding sections off to the side.
 */
export function EventTabNav({
  eventPath,
  eventName,
  tabs,
}: {
  eventPath: string;
  eventName: string;
  tabs: readonly EventTab[];
}) {
  const active = useActiveSegment();
  return (
    <nav aria-label={`${eventName} sections`} data-testid="event-tabs">
      <ul className="flex flex-wrap gap-x-1 border-b border-border-hairline">
        {tabs.map((tab) => {
          const current = tab.segment === active;
          return (
            <li key={tab.segment || "venue"}>
              <Link
                href={hrefFor(eventPath, tab.segment)}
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
