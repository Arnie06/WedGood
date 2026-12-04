"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { buttonClasses } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { LINK_GROUPS, type LinkOption } from "@/domain/tasks/links";

/**
 * "Related to" filter for the checklist: applies as soon as a choice is made. A plain GET form, so
 * it also works without JavaScript (the Show button appears only then). Other query values (the
 * chosen view) are kept; sorting is kept too since it applies to any subset.
 */
export function TaskLinkFilter({
  path,
  query,
  options,
  value,
}: {
  path: string;
  query: Record<string, string | string[] | undefined>;
  /** Records that have to-dos, with the count in the label. */
  options: readonly LinkOption[];
  value: string;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const selectRef = useRef<HTMLSelectElement>(null);
  // Back/forward or a link changed the address: show the filter that now applies.
  useEffect(() => {
    if (selectRef.current && selectRef.current.value !== value) selectRef.current.value = value;
  }, [value]);

  const kept = Object.entries(query).flatMap(([k, v]) =>
    k === "about" || v === undefined ? [] : (Array.isArray(v) ? v : [v]).map((x) => [k, x]),
  );

  function go(next: string) {
    const params = new URLSearchParams(kept);
    if (next) params.set("about", next);
    const qs = params.toString();
    startTransition(() => router.push(qs ? `${path}?${qs}` : path, { scroll: false }));
  }

  return (
    <form action={path} method="get" className="flex items-end gap-2">
      {kept.map(([k, v], i) => (
        <input key={`${k}-${i}`} type="hidden" name={k} value={v} />
      ))}
      <SelectField
        ref={selectRef}
        label="Related to"
        name="about"
        defaultValue={value}
        onChange={(e) => go(e.currentTarget.value)}
        className="min-w-0 flex-1 sm:w-72 sm:flex-none"
      >
        <option value="">All tasks</option>
        {value !== "" && !options.some((o) => o.value === value) && (
          <option value={value}>Current filter</option>
        )}
        {LINK_GROUPS.map((group) => {
          const inGroup = options.filter((o) => o.group === group);
          return inGroup.length === 0 ? null : (
            <optgroup key={group} label={group}>
              {inGroup.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </optgroup>
          );
        })}
      </SelectField>
      <noscript>
        <button type="submit" className={buttonClasses({ variant: "outline" })}>
          Show
        </button>
      </noscript>
    </form>
  );
}
