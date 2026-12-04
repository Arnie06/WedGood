"use client";

import { Check, ChevronsUpDown, CircleAlert, Plus, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";

export type SearchOption = {
  value: string;
  label: string;
  /** Shown quietly on the right, e.g. "4 venues". */
  detail?: string | undefined;
  /** Options with the same group are listed under one heading. */
  group?: string | undefined;
  /** Extra words that should find this option (aliases, codes). */
  keywords?: string | undefined;
};

/** Lower case, no accents, single spaces: "Québec" finds "quebec". */
function fold(text: string): string {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

type Row =
  | { kind: "group"; label: string; id: string }
  | { kind: "option"; option: SearchOption; id: string; index: number }
  | { kind: "create"; query: string; id: string; index: number };

/**
 * A select with a search box, for long lists (countries, states, regions). It follows
 * the WAI-ARIA combobox pattern: the button opens a popup whose search box is the combobox
 * and controls a listbox; arrows move, Enter picks, Escape closes and returns focus. The
 * value is submitted through a hidden input, so it works in ordinary forms. Short lists
 * keep the native select, which is simpler on phones.
 */
export function SearchSelect({
  label,
  name,
  options,
  value,
  defaultValue = "",
  onChange,
  placeholder = "Choose…",
  searchPlaceholder = "Type to search…",
  hint,
  error,
  disabled,
  required,
  onCreate,
  createLabel = (q) => `Create “${q}”`,
  className,
}: {
  label: string;
  name?: string | undefined;
  options: readonly SearchOption[];
  /** Controlled value; leave out to let the field keep its own. */
  value?: string | undefined;
  defaultValue?: string | undefined;
  onChange?: ((value: string) => void) | undefined;
  /** Shown when no option is chosen. An option with value "" is a normal choice too. */
  placeholder?: string | undefined;
  searchPlaceholder?: string | undefined;
  hint?: string | undefined;
  error?: string | undefined;
  disabled?: boolean | undefined;
  required?: boolean | undefined;
  /** Offers "Create …" for a search with no exact match. */
  onCreate?: ((query: string) => void) | undefined;
  createLabel?: ((query: string) => string) | undefined;
  className?: string | undefined;
}) {
  const id = useId();
  const labelId = `${id}-label`;
  const valueId = `${id}-value`;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const listId = `${id}-list`;
  const [own, setOwn] = useState(defaultValue);
  const current = value ?? own;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const selected = options.find((o) => o.value === current);

  const rows = useMemo(() => {
    const q = fold(query);
    const shown = q
      ? options.filter((o) => fold(`${o.label} ${o.keywords ?? ""}`).includes(q))
      : options;
    const out: Row[] = [];
    let index = 0;
    let lastGroup: string | undefined;
    for (const option of shown) {
      if (option.group && option.group !== lastGroup) {
        out.push({ kind: "group", label: option.group, id: `${id}-g-${out.length}` });
      }
      lastGroup = option.group;
      out.push({ kind: "option", option, id: `${id}-o-${index}`, index });
      index += 1;
    }
    const exact = shown.some((o) => fold(o.label) === q);
    if (onCreate && q && !exact) {
      out.push({ kind: "group", label: "Create new", id: `${id}-g-create` });
      out.push({ kind: "create", query: query.trim(), id: `${id}-create`, index });
    }
    return out;
  }, [options, query, onCreate, id]);

  const choices = rows.filter((r) => r.kind !== "group") as Exclude<Row, { kind: "group" }>[];
  const activeRow = choices[active];

  function show() {
    if (disabled) return;
    setQuery("");
    const at = options.findIndex((o) => o.value === current);
    setActive(Math.max(0, at));
    setOpen(true);
  }

  function close(focusTrigger = true) {
    setOpen(false);
    if (focusTrigger) trigger.current?.focus();
  }

  function pick(row: Exclude<Row, { kind: "group" }>) {
    if (row.kind === "create") {
      onCreate?.(row.query);
    } else {
      if (value === undefined) setOwn(row.option.value);
      onChange?.(row.option.value);
    }
    close();
  }

  // Focus the search box when opened; keep the active option in view.
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  useEffect(() => {
    if (!open || !activeRow) return;
    list.current
      ?.querySelector(`#${CSS.escape(activeRow.id)}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, activeRow]);
  // A click outside closes without changing anything.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  function onSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    const last = choices.length - 1;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(last, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Home" && e.ctrlKey) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End" && e.ctrlKey) {
      e.preventDefault();
      setActive(Math.max(0, last));
    } else if (e.key === "Enter") {
      // Never submits the surrounding form.
      e.preventDefault();
      if (activeRow) pick(activeRow);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "Tab") {
      close(false);
    }
  }

  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  const countText =
    choices.length === 0
      ? "No matches"
      : `${choices.length} ${choices.length === 1 ? "option" : "options"}`;

  return (
    <div ref={root} className={cn("relative space-y-1.5", className)}>
      <span id={labelId} className="block text-label-lg font-semibold text-ink">
        {label}
        {required && <span className="font-normal text-ink-muted"> (required)</span>}
      </span>
      {name !== undefined && <input type="hidden" name={name} value={current} />}
      <button
        ref={trigger}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={`${labelId} ${valueId}`}
        aria-describedby={describedBy}
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            show();
          }
        }}
        className={cn(
          "flex min-h-12 w-full items-center justify-between gap-2 rounded-control border bg-surface-sunken px-4 py-2 text-left text-body-md text-ink focus-visible:border-focus disabled:cursor-not-allowed disabled:opacity-60",
          error ? "border-danger" : "border-border-control",
        )}
      >
        <span id={valueId} className={cn("min-w-0 truncate", !selected && "text-ink-muted")}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-ink-muted" />
      </button>
      {open && (
        <div className="absolute inset-x-0 top-full z-40 mt-1 overflow-hidden rounded-card border border-border-hairline bg-surface shadow-ambient-sm">
          <div className="flex items-center gap-2 border-b border-border-hairline px-3">
            <Search aria-hidden="true" className="size-4 shrink-0 text-ink-muted" />
            <input
              ref={input}
              type="text"
              role="combobox"
              aria-label={`Search ${label}`}
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeRow?.id}
              autoComplete="off"
              placeholder={searchPlaceholder}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onSearchKey}
              className="min-h-11 w-full bg-transparent py-2 text-body-md text-ink outline-none placeholder:text-ink-muted"
            />
          </div>
          <p className="sr-only" role="status" aria-live="polite">
            {countText}
          </p>
          <ul
            ref={list}
            id={listId}
            role="listbox"
            aria-labelledby={labelId}
            className="max-h-72 overflow-y-auto p-1"
          >
            {choices.length === 0 && (
              <li role="presentation" className="px-3 py-2 text-body-md text-ink-muted">
                No matches.
              </li>
            )}
            {rows.map((row) => {
              if (row.kind === "group") {
                return (
                  <li
                    key={row.id}
                    role="presentation"
                    className="px-3 pt-2 pb-1 text-label-md font-semibold text-ink-muted"
                  >
                    {row.label}
                  </li>
                );
              }
              const isActive = activeRow?.id === row.id;
              if (row.kind === "create") {
                return (
                  <li
                    key={row.id}
                    id={row.id}
                    role="option"
                    aria-selected={false}
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => pick(row)}
                    onPointerMove={() => setActive(row.index)}
                    className={cn(
                      "flex min-h-11 cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-body-md font-semibold text-action-emphasis",
                      isActive && "bg-surface-sunken",
                    )}
                  >
                    <Plus aria-hidden="true" className="size-4 shrink-0" />
                    {createLabel(row.query)}
                  </li>
                );
              }
              const isSelected = row.option.value === current;
              return (
                <li
                  key={row.id}
                  id={row.id}
                  role="option"
                  aria-selected={isSelected}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => pick(row)}
                  onPointerMove={() => setActive(row.index)}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-body-md text-ink",
                    isActive && "bg-surface-sunken",
                  )}
                >
                  <Check
                    aria-hidden="true"
                    className={cn("size-4 shrink-0", isSelected ? "opacity-100" : "opacity-0")}
                  />
                  <span className="min-w-0 flex-1 wrap-anywhere">{row.option.label}</span>
                  {row.option.detail && (
                    <span className="shrink-0 text-body-sm text-ink-muted">
                      {row.option.detail}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {hint && (
        <p id={hintId} className="text-body-sm italic text-ink-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="flex items-start gap-1.5 text-body-sm text-danger">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}
