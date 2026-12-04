export const MAX_CATEGORY_LENGTH = 60;

export function parseCollectionCategory(value: string): string | null {
  const category = value.trim();
  if ([...category].length > MAX_CATEGORY_LENGTH || /\p{Cc}/u.test(category)) return null;
  return category;
}

export function categoryOptions(values: (string | null)[]) {
  const options = new Map<string, string>();
  for (const value of values) {
    if (value && !options.has(value.toLowerCase())) options.set(value.toLowerCase(), value);
  }
  return Array.from(options, ([key, label]) => ({ key, label })).sort((a, b) =>
    a.label.localeCompare(b.label),
  );
}
