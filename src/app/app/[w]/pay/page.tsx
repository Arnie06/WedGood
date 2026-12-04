import { redirect } from "next/navigation";

/** Pay was renamed Money (ADR-042). */
export default async function PayPage({ params }: { params: Promise<{ w: string }> }) {
  redirect(`/app/${(await params).w}/money`);
}
