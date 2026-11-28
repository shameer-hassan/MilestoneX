import Link from "next/link";
import { Logo } from "@/components/shell/logo";
import { WalletControl } from "@/components/web3/wallet-control";

/** Header for public pages (landing). */
export function MarketingHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/95">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-2 px-4 sm:gap-4 sm:px-6">
        <Link href="/" className="rounded-md" aria-label="MilestoneX home">
          <Logo compact />
        </Link>
        <nav aria-label="Primary" className="ml-6 hidden items-center gap-6 text-body-sm font-medium md:flex">
          <Link href="/dashboard" className="rounded-sm hover:underline underline-offset-4">
            Dashboard
          </Link>
        </nav>
        <div className="ml-auto">
          <WalletControl />
        </div>
      </div>
    </header>
  );
}
