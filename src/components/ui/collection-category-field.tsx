"use client";

import { useId } from "react";
import { TextField } from "@/components/ui/text-field";
import { MAX_CATEGORY_LENGTH } from "@/domain/collections/categories";

export function CollectionCategoryField({
  value,
  suggestions = [],
  examples,
  error,
}: {
  value: string;
  suggestions?: string[];
  examples: string;
  error?: string | undefined;
}) {
  const listId = useId();
  return (
    <>
      <TextField
        label="Category"
        name="collectionCategory"
        hint={`Optional. Type a category name, such as ${examples}.`}
        defaultValue={value}
        list={suggestions.length ? listId : undefined}
        maxLength={MAX_CATEGORY_LENGTH}
        autoComplete="off"
        error={error}
      />
      {suggestions.length > 0 && (
        <datalist id={listId}>
          {suggestions.map((label) => (
            <option key={label} value={label} />
          ))}
        </datalist>
      )}
    </>
  );
}
