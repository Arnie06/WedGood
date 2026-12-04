import { ImageIcon } from "lucide-react";
import { cn } from "@/lib/cn";

export function CollectionPhoto({
  src,
  className,
}: {
  src?: string | undefined;
  className?: string;
}) {
  return (
    <div className={cn("relative overflow-hidden bg-surface-sunken", className)}>
      {src ? (
        // Authenticated routes stream private images with the viewer's cookies.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
      ) : (
        <div
          className="flex size-full items-center justify-center text-ink-muted"
          aria-hidden="true"
        >
          <ImageIcon className="size-6 opacity-60" />
        </div>
      )}
    </div>
  );
}
