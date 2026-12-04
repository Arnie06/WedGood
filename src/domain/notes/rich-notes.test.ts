import { describe, expect, it } from "vitest";
import { escapeNoteText, plainNote, readNote, RICH_NOTE_PREFIX } from "./rich-notes";

describe("rich discovery notes", () => {
  it("keeps existing notes and pasted markup as literal text", () => {
    const literal = "<b>Existing notes & <script></script></b>";
    expect(readNote(literal)).toEqual([literal]);
    const stored = RICH_NOTE_PREFIX + "<b>" + escapeNoteText(literal) + "</b>";
    expect(readNote(stored)).toEqual([{ tag: "b", children: [literal] }]);
    expect(plainNote(stored)).toBe(literal);
  });

  it("restores marks and lists and searches through inline formatting", () => {
    const stored = RICH_NOTE_PREFIX + "Venue <b>with</b> access<ul><li><i>Garden</i></li></ul>";
    expect(plainNote(stored)).toContain("Venue with access");
    expect(readNote(stored).at(-1)).toEqual({
      tag: "ul",
      children: [{ tag: "li", children: [{ tag: "i", children: ["Garden"] }] }],
    });
  });

  it("falls back to literal text for malformed markup", () => {
    for (const suffix of ["<ul>missing item</ul>", "</b>", "<div><b>unclosed", "<li>orphan</li>"]) {
      const stored = RICH_NOTE_PREFIX + suffix;
      expect(readNote(stored)).toEqual([stored]);
    }
  });
});
