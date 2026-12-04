"use client";

import { EllipsisVertical } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { TrayButton } from "@/components/ui/tray";
import { DeleteGuestForm, EditGuestSheet } from "@/features/guests/guest-forms";

const item =
  "flex min-h-11 w-full items-center px-4 py-2 text-left text-body-md hover:bg-surface-sunken focus-visible:bg-surface-sunken";

/**
 * The three-dot menu on a guest row: Edit (a sheet that loads the guest, including private notes,
 * when it opens; see EditGuestSheet) and Delete (a confirmation sheet; see DeleteGuestForm).
 * A plain disclosure menu: Escape or a click elsewhere closes it, arrow keys move between items,
 * and focus returns to the button.
 */
export function GuestRowMenu({
  workspaceId,
  guestId,
  version,
  name,
}: {
  workspaceId: string;
  guestId: string;
  version: number;
  name: string;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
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
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = [...(wrapper.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === "ArrowDown" ? at + 1 : at - 1;
    items[(next + items.length) % items.length]?.focus();
  }

  return (
    <div ref={wrapper} className="relative" onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        aria-label={`More actions for ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex size-11 items-center justify-center rounded-full text-ink-muted hover:bg-surface-sunken hover:text-ink"
      >
        <EllipsisVertical aria-hidden="true" className="size-5" />
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={`Actions for ${name}`}
          className="absolute top-full right-0 z-20 mt-1 w-44 overflow-hidden rounded-card border border-border-hairline bg-surface py-1 shadow-ambient-sm"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              setEditing(true);
            }}
            className={item}
          >
            Edit
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              setConfirming(true);
            }}
            className={`${item} text-danger`}
          >
            Delete
          </button>
        </div>
      )}
      <TrayButton
        trigger={() => null}
        title="Edit guest"
        description={name}
        isOpen={editing}
        onClosed={() => {
          setEditing(false);
          button.current?.focus();
        }}
      >
        <EditGuestSheet workspaceId={workspaceId} guestId={guestId} />
      </TrayButton>
      <TrayButton
        trigger={() => null}
        title={`Delete ${name}?`}
        isOpen={confirming}
        onClosed={() => {
          setConfirming(false);
          button.current?.focus();
        }}
      >
        <DeleteGuestForm
          workspaceId={workspaceId}
          guestId={guestId}
          version={version}
          name={name}
        />
      </TrayButton>
    </div>
  );
}
