"use client";

import { Bold, Italic, List, ListOrdered } from "lucide-react";
import { useId, useImperativeHandle, useRef, useState, type Ref } from "react";
import { NOTE_TAGS, RICH_NOTE_PREFIX, escapeNoteText, plainNote } from "@/domain/notes/rich-notes";
import { cn } from "@/lib/cn";
import { RichNoteContent, noteContentClass } from "./rich-note-content";

const formatting = [
  { label: "Bold", command: "bold", Icon: Bold },
  { label: "Italic", command: "italic", Icon: Italic },
  { label: "Bulleted list", command: "insertUnorderedList", Icon: List },
  { label: "Numbered list", command: "insertOrderedList", Icon: ListOrdered },
] as const;

function serialize(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return escapeNoteText(node.textContent ?? "");
  if (!(node instanceof HTMLElement)) return "";
  const tag = { STRONG: "b", EM: "i", P: "div" }[node.tagName] ?? node.tagName.toLowerCase();
  if (tag === "br") return "<br>";
  const contents = Array.from(node.childNodes, serialize).join("");
  return NOTE_TAGS.some((allowed) => allowed === tag) ? `<${tag}>${contents}</${tag}>` : contents;
}

export type RichNoteHandle = { getText: () => string; replaceText: (value: string) => void };

export function RichNoteField({
  name,
  label,
  defaultValue = "",
  error,
  required,
  maxLength,
  onValueChange,
  hint,
  editorRef,
}: {
  name?: string;
  label: string;
  defaultValue?: string;
  required?: boolean;
  maxLength?: number;
  onValueChange?: (value: string) => void;
  error?: string | undefined;
  hint?: string;
  editorRef?: Ref<RichNoteHandle>;
}) {
  const id = useId();
  const editor = useRef<HTMLDivElement>(null);
  const selection = useRef<Range | null>(null);
  const [initial] = useState(defaultValue);
  const [value, setValue] = useState(defaultValue);
  const displayedError =
    error ??
    (maxLength && [...value].length > maxLength
      ? `Shorten this to ${maxLength} characters, including formatting.`
      : undefined);
  const [active, setActive] = useState<Record<string, boolean>>({});

  useImperativeHandle(
    editorRef,
    () => ({
      getText: () => plainNote(value),
      replaceText: (text) => {
        if (editor.current) editor.current.textContent = text;
        selection.current = null;
        setValue(text);
      },
    }),
    [value],
  );

  function sync() {
    const field = editor.current;
    if (!field) return;
    const plain = field.innerText.trim();
    const markup = Array.from(field.childNodes, serialize).join("");
    const rich = /<(?:b|i|ul|ol)>/.test(markup) || plain.startsWith(RICH_NOTE_PREFIX);
    const next = plain ? (rich ? RICH_NOTE_PREFIX + markup : plain) : "";
    setValue(next);
    onValueChange?.(next);
  }

  function rememberSelection() {
    const cursor = window.getSelection();
    if (
      !cursor?.rangeCount ||
      !editor.current?.contains(cursor.anchorNode) ||
      !editor.current?.contains(cursor.focusNode)
    )
      return;
    selection.current = cursor.getRangeAt(0).cloneRange();
    setActive(
      Object.fromEntries(
        formatting.map(({ command }) => [command, document.queryCommandState(command)]),
      ),
    );
  }

  return (
    <div className="space-y-1.5">
      <span id={id + "-label"} className="block text-label-lg font-semibold">
        {label}
        {required && <span className="font-normal text-ink-muted"> (required)</span>}
      </span>
      <div
        className={cn(
          "rounded-control border bg-surface-sunken",
          displayedError ? "border-danger" : "border-border-control",
        )}
      >
        <div
          role="group"
          aria-label={label + " formatting"}
          className="flex flex-wrap gap-1 border-b border-border-hairline px-1"
        >
          {formatting.map(({ label: tool, command, Icon }) => (
            <button
              key={command}
              type="button"
              aria-label={tool}
              title={tool}
              aria-pressed={active[command] ?? false}
              className="grid size-11 place-items-center rounded-control text-ink-muted hover:bg-surface aria-pressed:bg-nav-selected-bg aria-pressed:text-nav-selected"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                editor.current?.focus();
                const cursor = window.getSelection();
                if (
                  cursor &&
                  selection.current &&
                  editor.current?.contains(selection.current.commonAncestorContainer)
                ) {
                  cursor.removeAllRanges();
                  cursor.addRange(selection.current);
                }
                // Native editing keeps formatting changes in the browser's undo history.
                document.execCommand(command);
                sync();
                rememberSelection();
              }}
            >
              <Icon aria-hidden="true" className="size-4" />
            </button>
          ))}
        </div>
        <div
          role="textbox"
          aria-multiline="true"
          aria-labelledby={id + "-label"}
          aria-required={required}
          aria-invalid={displayedError ? true : undefined}
          aria-describedby={
            [hint && id + "-hint", displayedError && id + "-error"].filter(Boolean).join(" ") ||
            undefined
          }
          contentEditable
          id={id}
          suppressContentEditableWarning
          ref={editor}
          className={cn("min-h-20 rounded-b-control px-3 py-3 text-body-md", noteContentClass)}
          onInput={() => {
            sync();
            rememberSelection();
          }}
          onKeyUp={rememberSelection}
          onPointerUp={rememberSelection}
          onBlur={rememberSelection}
          onPaste={(event) => {
            event.preventDefault();
            document.execCommand("insertText", false, event.clipboardData.getData("text/plain"));
          }}
          onDrop={(event) => event.preventDefault()}
        >
          <RichNoteContent value={initial} />
        </div>
      </div>
      {name && <input type="hidden" name={name} value={value} />}
      {hint && (
        <p id={id + "-hint"} className="text-body-sm italic text-ink-muted">
          {hint}
        </p>
      )}
      {displayedError && (
        <p id={id + "-error"} className="text-body-sm text-danger">
          {displayedError}
        </p>
      )}
    </div>
  );
}
