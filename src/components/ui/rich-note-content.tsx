import { createElement, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { readNote, type NoteNode } from "@/domain/notes/rich-notes";

function noteElement(node: NoteNode, key: number): ReactNode {
  if (typeof node === "string") return node;
  if (node.tag === "br") return <br key={key} />;
  const tag = node.tag === "b" ? "strong" : node.tag === "i" ? "em" : node.tag;
  return createElement(tag, { key }, node.children.map(noteElement));
}

export const noteContentClass =
  "wrap-anywhere whitespace-pre-wrap [&_ul]:list-disc [&_ol]:list-decimal [&_li]:ml-5";

export function RichNoteContent({ value, className }: { value: string; className?: string }) {
  return <div className={cn(noteContentClass, className)}>{readNote(value).map(noteElement)}</div>;
}
