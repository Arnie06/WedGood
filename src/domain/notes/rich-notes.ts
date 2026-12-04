// The prefix distinguishes new formatting from the plain text already stored in notes columns.
export const RICH_NOTE_PREFIX = "@wedgood:note:1:";
export const NOTE_TAGS = ["b", "i", "ul", "ol", "li", "div"] as const;
export type NoteTag = (typeof NOTE_TAGS)[number];
export type NoteNode = string | { tag: NoteTag | "br"; children: NoteNode[] };

export function escapeNoteText(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function decodeNoteText(value: string) {
  return value.replace(/&(?:amp|lt|gt);/g, (entity) =>
    entity === "&lt;" ? "<" : entity === "&gt;" ? ">" : "&",
  );
}

export function readNote(value: string): NoteNode[] {
  if (!value.startsWith(RICH_NOTE_PREFIX)) return [value];
  const children: NoteNode[] = [];
  const stack: { tag: NoteTag | null; children: NoteNode[] }[] = [{ tag: null, children }];
  const body = value.slice(RICH_NOTE_PREFIX.length);
  for (const token of body.split(/(<\/?(?:b|i|ul|ol|li|div)>|<br>)/g)) {
    if (!token) continue;
    const current = stack.at(-1);
    if (!current) return [value];
    if (token.startsWith("</") && token === `</${current.tag}>`) {
      stack.pop();
      continue;
    }
    if (token === "<br>" && current.tag !== "ul" && current.tag !== "ol") {
      current.children.push({ tag: "br", children: [] });
      continue;
    }
    const tag = NOTE_TAGS.find((candidate) => token === `<${candidate}>`);
    const inList = current.tag === "ul" || current.tag === "ol";
    if (tag && (tag === "li") === inList) {
      if (stack.length >= 20) return [value];
      const node = { tag, children: [] };
      current.children.push(node);
      stack.push(node);
    } else if (!tag && !inList && !token.startsWith("</")) {
      current.children.push(decodeNoteText(token));
    } else {
      return [value];
    }
  }
  return stack.length === 1 ? children : [value];
}

export function plainNote(value: string): string {
  function text(node: NoteNode): string {
    if (typeof node === "string") return node;
    const content = node.children.map(text).join("");
    return node.tag === "b" || node.tag === "i" ? content : `\n${content}\n`;
  }
  return readNote(value).map(text).join("").trim();
}
