import type { Metadata } from "next";
import {
  CandidateDirectory,
  type DiscoverPageProps,
} from "@/features/discover/candidate-directory";

export const metadata: Metadata = { title: "Vendors" };

export default function DiscoverPage(props: DiscoverPageProps) {
  return <CandidateDirectory {...props} kind="vendor" />;
}
