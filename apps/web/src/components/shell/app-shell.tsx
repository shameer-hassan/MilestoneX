"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  FilePlus2,
  Gavel,
  HandCoins,
  History,
  LayoutDashboard,
  Menu,
  Palette,
  type LucideIcon,
} from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Logo } from "@/components/shell/logo";
import { WalletControl } from "@/components/web3/wallet-control";
import { GlobalBanners } from "@/components/web3/global-banners";
import { requestCreateAgreementReset } from "@/lib/create-agreement-reset";

type NavItem = { label: string; href?: string; icon: LucideIcon };

const NAV: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Create agreement", href: "/agreements/new", icon: FilePlus2 },
  { label: "Claim funds", href: "/claim", icon: HandCoins },
  { label: "Disputes", href: "/disputes", icon: Gavel },
  { label: "History", href: "/history", icon: History },
  { label: "Design system", href: "/design-system", icon: Palette },
];

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const items = NAV;
  return (
    <nav aria-label="Main">
      <ul className="grid gap-1">
        {items.map((item) => {
          const Icon = item.icon;
          const active = item.href ? (item.href === "/agreements/new" ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`)) : false;
          const base =
            "flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-body-sm font-medium transition-colors";
          if (!item.href) {
            return (
              <li key={item.label}>
                <span aria-disabled="true" className={cn(base, "cursor-not-allowed text-muted-foreground")}>
                  <Icon className="size-4" aria-hidden />
                  <span className="flex-1">{item.label}</span>
                  <span className="rounded-full bg-secondary px-2 py-0.5 text-caption text-secondary-foreground">Soon</span>
                </span>
              </li>
            );
          }
          return (
            <li key={item.label}>
              <Link
                href={item.href}
                onClick={() => {
                  // Already on the wizard route: Next.js will not remount the page, so ask it to start fresh.
                  if (item.href === "/agreements/new" && pathname === item.href) requestCreateAgreementReset();
                  onNavigate?.();
                }}
                aria-current={active ? "page" : undefined}
                className={cn(
                  base,
                  active ? "bg-secondary text-secondary-foreground" : "text-foreground hover:bg-secondary"
                )}
              >
                <Icon className="size-4" aria-hidden />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Application shell for dashboard routes: top bar + sidebar (desktop), drawer (mobile/tablet), global notices. */
export function AppShell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur-none">
        <div className="mx-auto flex h-16 w-full max-w-[90rem] items-center gap-2 px-4 sm:gap-3 sm:px-6">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger
              render={
                <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation menu">
                  <Menu aria-hidden />
                </Button>
              }
            />
            <SheetContent side="left" className="w-72 max-w-[85vw] p-4">
              <SheetHeader className="p-0">
                <SheetTitle>
                  <Logo />
                </SheetTitle>
                <SheetDescription className="sr-only">Site navigation</SheetDescription>
              </SheetHeader>
              <React.Suspense fallback={null}>
                <NavList onNavigate={() => setOpen(false)} />
              </React.Suspense>
            </SheetContent>
          </Sheet>
          <Link href="/" className="rounded-md" aria-label="MilestoneX home">
            <Logo compact />
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <WalletControl />
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[90rem] flex-1">
        <aside className="hidden w-64 shrink-0 border-r border-border bg-sidebar p-4 lg:block">
          <React.Suspense fallback={null}>
            <NavList />
          </React.Suspense>
        </aside>
        <main id="main" className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
          <div className="mb-6 empty:hidden">
            <GlobalBanners />
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
