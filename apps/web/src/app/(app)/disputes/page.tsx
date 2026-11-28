import type { Metadata } from "next";
import { DisputesPage } from "@/components/pages/disputes-page";

export const metadata: Metadata = { title: "Disputes" };

export default function Page() {
  return <DisputesPage />;
}
