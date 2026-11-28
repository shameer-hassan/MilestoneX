import type { Metadata } from "next";
import { Suspense } from "react";
import { AgreementSkeleton } from "@/components/pages/agreement-page";
import { DisputeDetailPage } from "@/components/pages/dispute-detail-page";

export const metadata: Metadata = { title: "Dispute" };

async function Resolved({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DisputeDetailPage id={id} />;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<AgreementSkeleton />}>
      <Resolved params={params} />
    </Suspense>
  );
}
