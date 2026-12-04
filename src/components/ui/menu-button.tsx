"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { buttonClasses, type ButtonVariant } from "@/components/ui/button";
import { cn } from "@/lib/cn";

export type MenuEntry =
  | {
      key: string;
      label: ReactNode;
      onSelect: () => void;
      tone?: "danger";
      /** Short muted text after the label ("current"). */
      note?: string | undefined;
    }
  | { key: string; separator: true };

const itemClass =
  "flex min-h-11 w-full items-center justify-between gap-3 px-4 py-2 text-left text-body-md hover:bg-surface-sunken focus-visible:bg-surface-sunken";

/**
 * A button that opens a list of actions (the same disclosure-menu behaviour as the guest row
 * menu): arrow keys move, Escape or a click elsewhere closes, Tab leaves, and focus returns to
 * the button after a choice.
 */
export function MenuButton({
  label,
  ariaLabel,
  menuLabel,
  entries,
  placement = "below",
  align = "start",
  variant = "outline",
  disabled,
  className,
}: {
  label: ReactNode;
  ariaLabel?: string | undefined;
  /** Accessible name of the opened list. */
  menuLabel: string;
  entries: readonly MenuEntry[];
  /** "above" for controls near the bottom of the screen. */
  placement?: "above" | "below";
  align?: "start" | "end";
  variant?: ButtonVariant;
  disabled?: boolean | undefined;
  className?: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    wrapper.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  function onKeyDown(event: React.KeyboardEvent) {
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      button.current?.focus();
      return;
    }
    if (event.key === "Tab") {
      setOpen(false);
      return;
    }
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const items = [...(wrapper.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : event.key === "ArrowDown"
            ? at + 1
            : at - 1;
    items[(next + items.length) % items.length]?.focus();
  }

  return (
    <div ref={wrapper} className="relative" onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className={buttonClasses({ variant, size: "sm", className: cn("gap-1.5 px-3", className) })}
      >
        {label}
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "size-4 transition-transform motion-reduce:transition-none",
            open && "rotate-180",
          )}
        />
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={menuLabel}
          className={cn(
            "absolute z-30 max-h-80 w-max max-w-[min(18rem,calc(100vw-2rem))] min-w-48 overflow-y-auto rounded-card border border-border-hairline bg-surface py-1 shadow-ambient-sm",
            placement === "above" ? "bottom-full mb-2" : "top-full mt-1",
            align === "end" ? "right-0" : "left-0",
          )}
        >
          {entries.map((entry) =>
            "separator" in entry ? (
              <div
                key={entry.key}
                role="separator"
                className="my-1 border-t border-border-hairline"
              />
            ) : (
              <button
                key={entry.key}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  button.current?.focus();
                  entry.onSelect();
                }}
                className={cn(itemClass, entry.tone === "danger" && "text-status-danger-fg")}
              >
                <span className="min-w-0 wrap-anywhere">{entry.label}</span>
                {entry.note && (
                  <span className="shrink-0 text-body-sm text-ink-muted">{entry.note}</span>
                )}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
