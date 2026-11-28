import type { Metadata } from "next";
import { Suspense } from "react";
import { AgreementPage, AgreementSkeleton } from "@/components/pages/agreement-page";

export const metadata: Metadata = { title: "Agreement" };

async function Resolved({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AgreementPage id={id} />;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<AgreementSkeleton />}>
      <Resolved params={params} />
    </Suspense>
  );
}
