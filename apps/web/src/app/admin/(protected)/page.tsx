import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminPage } from "@/components/pages/admin-page";

export const metadata: Metadata = { title: "Admin" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <AdminPage />
    </Suspense>
  );
}
