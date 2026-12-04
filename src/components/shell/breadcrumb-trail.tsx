import { ChevronRight } from "lucide-react";
import Link from "next/link";

export type WorkspaceCrumb = { path: string; label: string };

export function BreadcrumbTrail({
  basePath,
  crumbs,
}: {
  basePath: string;
  crumbs: readonly WorkspaceCrumb[];
}) {
  if (!crumbs.length) return null;
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex flex-wrap items-center gap-x-2 text-body-sm text-ink-muted">
        {crumbs.map((crumb, index) => (
          <li key={crumb.path} className="flex max-w-full min-w-0 items-center gap-2">
            {index > 0 && <ChevronRight aria-hidden="true" className="size-3.5 shrink-0" />}
            {index === crumbs.length - 1 ? (
              <span aria-current="page" className="font-semibold wrap-anywhere text-ink">
                {crumb.label}
              </span>
            ) : (
              <Link
                href={crumb.path ? `${basePath}/${crumb.path}` : basePath}
                className="inline-flex min-h-11 min-w-0 items-center wrap-anywhere underline-offset-4 hover:underline"
              >
                {crumb.label}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
