"use client";

import { ClipboardPlus } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { TrayButton } from "@/components/ui/tray";
import { linkFromPath, linkValue } from "@/domain/tasks/links";
import { createTask, loadQuickTaskOptions, type QuickTaskOptions } from "@/server/plan/actions";
import { TaskForm } from "./task-form";

/**
 * The floating quick-add button (clipboard with a plus) in the bottom-right corner of every workspace page (for plan editors): adds a
 * to-do in a tray without leaving the page. On a venue, vendor or event page the to-do is linked to
 * that record by default; the person can change or clear it.
 */
export function QuickTaskButton({ workspaceId }: { workspaceId: string }) {
  const pathname = usePathname();
  return (
    <TrayButton
      title="Add a to-do"
      description="Saved to your checklist. You stay on this page."
      trigger={(open) => (
        <button
          type="button"
          onClick={open}
          aria-label="Quick add a to-do"
          title="Quick add a to-do"
          data-testid="quick-task"
          className="fixed right-4 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-30 grid size-14 place-items-center rounded-full bg-action-emphasis text-on-action-emphasis shadow-ambient-sm transition-colors hover:bg-action-emphasis-hover focus-visible:outline-offset-4 lg:right-8 lg:bottom-8"
        >
          <ClipboardPlus aria-hidden="true" className="size-6" strokeWidth={1.75} />
        </button>
      )}
    >
      <QuickTaskForm workspaceId={workspaceId} pathname={pathname} />
    </TrayButton>
  );
}

/** Mounted each time the tray opens: fresh idempotency key, choices loaded for this moment. */
function QuickTaskForm({ workspaceId, pathname }: { workspaceId: string; pathname: string }) {
  const [options, setOptions] = useState<QuickTaskOptions | null>(null);
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    let live = true;
    loadQuickTaskOptions(workspaceId).then(
      (result) => live && setOptions(result),
      () =>
        live &&
        setOptions({
          status: "error",
          message: "We couldn't load your venues and events. You can still add the task.",
        }),
    );
    return () => {
      live = false;
    };
  }, [workspaceId]);

  if (options === null) {
    return (
      <p role="status" className="text-body-md text-ink-muted">
        Loading…
      </p>
    );
  }

  const links = options.status === "ok" ? options.links : [];
  const here = linkFromPath(pathname);
  const hereValue = here ? linkValue(here) : "";
  const suggested = links.find((o) => o.value === hereValue);

  return (
    <div className="space-y-4">
      {options.status === "error" && (
        <p role="status" className="text-body-md text-ink-muted">
          {options.message}
        </p>
      )}
      {suggested && (
        <p className="text-body-md text-ink-muted">
          Linked to <span className="font-semibold text-ink">{suggested.label}</span>. Change it
          under &ldquo;Related to&rdquo;.
        </p>
      )}
      <TaskForm
        action={createTask}
        rotateKey
        compact
        autoFocusTitle
        assignees={options.status === "ok" ? options.assignees : []}
        links={links}
        submitLabel="Add to-do"
        pendingLabel="Adding…"
        defaults={{
          title: "",
          notes: "",
          dueDate: "",
          assignee: "",
          link: suggested ? suggested.value : "",
        }}
        hidden={{ workspaceId, idempotencyKey }}
      />
    </div>
  );
}
