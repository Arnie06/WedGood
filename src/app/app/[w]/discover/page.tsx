import type { Metadata } from "next";
import {
  CandidateDirectory,
  type DiscoverPageProps,
} from "@/features/discover/candidate-directory";

export const metadata: Metadata = { title: "Venues & vendors" };

export default function DiscoverPage(props: DiscoverPageProps) {
  return <CandidateDirectory {...props} />;
}
