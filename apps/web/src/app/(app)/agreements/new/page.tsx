import type { Metadata } from "next";
import { CreateAgreementPage } from "@/components/pages/create-agreement-page";

export const metadata: Metadata = { title: "Create agreement" };

export default function Page() {
  return <CreateAgreementPage />;
}
