import type { Metadata } from "next";
import { SideBySide, type SideBySidePageProps } from "@/features/discover/side-by-side";

export const metadata: Metadata = { title: "Compare vendors" };

export default function CompareVendorsPage(props: SideBySidePageProps) {
  return <SideBySide {...props} kind="vendor" />;
}
