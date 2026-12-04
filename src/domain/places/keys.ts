/**
 * The comparison key for a place name: lower case, accents removed, punctuation as spaces,
 * spaces collapsed. "Saint-Émilion" and "saint emilion" share a key. The database uses
 * keys made the same way (`app_private.place_key`) for destination matching; keys are
 * stored already normalized, so both sides compare like with like.
 */
export function placeKey(text: string | null | undefined): string {
  return (text ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
