import { CircleAlert } from "lucide-react";
import { useId, type ReactNode, type ComponentProps } from "react";
import { cn } from "@/lib/cn";

type TextFieldProps = Omit<ComponentProps<"input">, "id"> & {
  label: string;
  labelAction?: ReactNode;
  hint?: string | undefined;
  error?: string | undefined;
};

/** Labelled input with hint and error text wired to aria-describedby. */
export function TextField({
  label,
  labelAction,
  hint,
  error,
  className,
  required,
  ...props
}: TextFieldProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <label htmlFor={id} className="block text-label-lg font-semibold text-ink">
          {label}
          {required && <span className="font-normal text-ink-muted"> (required)</span>}
        </label>
        {labelAction}
      </div>
      <input
        id={id}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cn(
          "block min-h-12 w-full rounded-control border bg-surface-sunken px-4 py-2 text-body-md text-ink placeholder:text-ink-muted placeholder:italic",
          "focus-visible:border-focus",
          error ? "border-danger" : "border-border-control",
        )}
        {...props}
      />
      {hint && (
        <p id={hintId} className="text-body-sm italic text-ink-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="flex items-start gap-1.5 text-body-sm text-danger">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}
