import { redirect } from "next/navigation";

/** Package was renamed Share (ADR-042). */
export default async function PackagePage({ params }: { params: Promise<{ w: string }> }) {
  redirect(`/app/${(await params).w}/share`);
}
