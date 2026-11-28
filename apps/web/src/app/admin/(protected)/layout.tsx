import * as React from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Logo } from "@/components/shell/logo";
import { GlobalBanners } from "@/components/web3/global-banners";
import { WalletControl } from "@/components/web3/wallet-control";
import { AdminSignOut } from "@/components/pages/admin-sign-out";
import { SESSION_COOKIE, verifySession } from "@/lib/admin-auth";

/** Second line of defence behind proxy.ts: the session cookie is verified on the server before any admin UI renders. */
async function SessionGate({ children }: { children: React.ReactNode }) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!verifySession(token, process.env.ADMIN_SESSION_SECRET)) redirect("/admin/login");
  return <>{children}</>;
}

/** Minimal admin shell: no dashboard navigation. Wallet connect stays because role transactions are signed by a wallet. */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-border bg-background">
        <div className="mx-auto flex h-16 w-full max-w-4xl items-center gap-3 px-4 sm:px-6">
          <Link href="/" className="rounded-md" aria-label="MilestoneX home">
            <Logo compact />
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <AdminSignOut />
            <WalletControl />
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">
        <div className="mb-6 empty:hidden">
          <GlobalBanners />
        </div>
        <React.Suspense fallback={null}>
          <SessionGate>{children}</SessionGate>
        </React.Suspense>
      </main>
    </div>
  );
}
