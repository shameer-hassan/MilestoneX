import type { Metadata } from "next";
import localFont from "next/font/local";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { Web3Providers } from "@/components/web3/providers";
import "./globals.css";

// Self-hosted variable fonts (SIL OFL, see src/app/fonts/LICENSE-*.txt):
// no network access to a font CDN is needed at build or run time.
const geistSans = localFont({
  src: "./fonts/Geist-Variable.woff2",
  variable: "--font-geist-sans",
  weight: "100 900",
  display: "swap",
});

const geistMono = localFont({
  src: "./fonts/GeistMono-Variable.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
  display: "swap",
});

const fraunces = localFont({
  src: "./fonts/Fraunces-Variable.woff2",
  variable: "--font-fraunces",
  weight: "100 900",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "MilestoneX", template: "%s · MilestoneX" },
  description:
    "Milestone-based escrow on Ethereum test networks. Funds are released when an authorized approver accepts delivered work.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${fraunces.variable} h-full`}
    >
      <body className="flex min-h-full flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
        >
          Skip to content
        </a>
        <Web3Providers>
          <TooltipProvider>{children}</TooltipProvider>
        </Web3Providers>
        <Toaster position="bottom-right" />
      </body>
    </html>
  );
}
