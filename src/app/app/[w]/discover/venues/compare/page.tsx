import type { Metadata } from "next";
import { SideBySide, type SideBySidePageProps } from "@/features/discover/side-by-side";

export const metadata: Metadata = { title: "Compare venues" };

export default function CompareVenuesPage(props: SideBySidePageProps) {
  return <SideBySide {...props} kind="venue" />;
}
