import Link from "next/link";
import { SearchX } from "lucide-react";
import { EmptyState } from "@/components/mx/empty-state";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-xl flex-col justify-center px-4 py-10" data-testid="not-found">
      <h1 className="sr-only">Page not found</h1>
      <EmptyState icon={SearchX} title="Page not found" description="That address does not exist in MilestoneX.">
        <Link href="/" className={buttonVariants()}>Back to the home page</Link>
      </EmptyState>
    </main>
  );
}
