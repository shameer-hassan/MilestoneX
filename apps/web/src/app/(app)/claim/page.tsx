import type { Metadata } from "next";
import { ClaimPage } from "@/components/pages/claim-page";

export const metadata: Metadata = { title: "Claim funds" };

export default function Page() {
  return <ClaimPage />;
}
