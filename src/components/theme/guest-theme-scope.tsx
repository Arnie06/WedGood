"use client";

import { useLayoutEffect, type ReactNode } from "react";
import type { GuestTheme } from "@/domain/display/theme";
import { cn } from "@/lib/cn";

/**
 * Shows guest pages in the couple's chosen theme (ADR-041), whatever the viewer has picked for the
 * app. The wrapper's data-theme styles it from the first server-rendered paint. On real guest pages
 * `page` also sets <html>, so the canvas around the page, overscroll and browser controls match;
 * the previous value comes back on leaving. The in-app preview leaves <html> alone.
 */
export function GuestThemeScope({
  theme,
  page = false,
  className,
  children,
}: {
  theme: GuestTheme;
  page?: boolean;
  className?: string;
  children: ReactNode;
}) {
  useLayoutEffect(() => {
    if (!page) return;
    const root = document.documentElement;
    const previous = root.getAttribute("data-theme");
    root.setAttribute("data-theme", theme);
    return () => {
      if (previous === null) root.removeAttribute("data-theme");
      else root.setAttribute("data-theme", previous);
    };
  }, [page, theme]);

  return (
    <div data-theme={theme} className={cn("min-h-dvh", className)}>
      {children}
    </div>
  );
}
