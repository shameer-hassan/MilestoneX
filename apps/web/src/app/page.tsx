import Link from "next/link";
import {
  ArrowRight,
  FileCheck2,
  Fingerprint,
  Hourglass,
  Landmark,
  Scale,
  ScrollText,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { MarketingHeader } from "@/components/shell/marketing-header";
import { Logo } from "@/components/shell/logo";
import { Stepper } from "@/components/mx/stepper";
import { StatusPill } from "@/components/mx/status-pill";
import { EthAmount } from "@/components/mx/eth-amount";
import { Banner } from "@/components/mx/banner";
import { appChain } from "@/lib/chain";
import { LEVEL1_EXPLANATION, TEST_NETWORK_NOTICE } from "@/lib/domain/copy";

const STEPS = [
  { title: "Create the terms", body: "The funder lists milestones, amounts, deadlines, an approver and an arbitrator. Terms cannot change afterwards." },
  { title: "Recipient accepts", body: "The recipient reviews the exact terms and accepts them. Acceptance is bound to a hash of those terms." },
  { title: "Funder deposits", body: "The full amount is locked in the escrow contract. Nobody, including us, can move it outside the rules." },
  { title: "Evidence is submitted", body: "The recipient uploads proof to IPFS. Only its fingerprint (hash) is recorded on-chain." },
  { title: "Approver decides", body: "The named approver accepts or rejects within the review window. Silence past the window counts as approval." },
  { title: "Funds are withdrawn", body: "Approved amounts become claimable. The recipient withdraws them in a separate step (pull payment)." },
];

const BENEFITS = [
  { icon: Landmark, title: "Funds locked by code", body: "Deposits sit in a contract that only follows the agreed rules. Withdrawals cannot be blocked by anyone else." },
  { icon: Hourglass, title: "Deadlines that work", body: "If an approver goes quiet or a deadline passes, anyone can trigger the pre-agreed outcome. No one has to chase." },
  { icon: Fingerprint, title: "Tamper-evident evidence", body: "Every file is fingerprinted on-chain. The app re-checks the fingerprint every time you open evidence." },
  { icon: Scale, title: "Disputes with a clear exit", body: "A named arbitrator can split a disputed amount. If they do not rule in time, an agreed split applies automatically." },
];

export default function Home() {
  return (
    <>
      <MarketingHeader />
      <main id="main" className="flex-1">
        {/* Hero */}
        <section className="border-b border-border bg-background">
          <div className="mx-auto grid w-full max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:py-20">
            <div className="animate-in fade-in slide-in-from-bottom-2 space-y-6 duration-700">
              <p className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-caption font-medium text-muted-foreground">
                <ShieldCheck className="size-3.5" aria-hidden />
                {TEST_NETWORK_NOTICE} Network: {appChain.name}
              </p>
              <h1 className="text-h1 sm:text-display">Pay for milestones, not promises.</h1>
              <p className="max-w-xl text-lead text-muted-foreground">
                MilestoneX holds a deposit in escrow and releases it milestone by milestone, once a person you named approves the delivered
                work. Every step is recorded on Ethereum.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <Link href="/agreements/new" className={buttonVariants({ size: "lg" })} data-testid="landing-create">
                  Create an agreement
                  <ArrowRight aria-hidden />
                </Link>
                <Link href="/dashboard" className={buttonVariants({ variant: "outline", size: "lg" })} data-testid="landing-dashboard">
                  Open dashboard
                </Link>
                <a href="#how-it-works" className={buttonVariants({ variant: "ghost", size: "lg" })}>
                  See how it works
                </a>
              </div>
            </div>

            <Card aria-labelledby="example-title">
              <CardHeader>
                <p className="text-caption font-medium tracking-wide text-muted-foreground uppercase">Illustration · demonstration data</p>
                <CardTitle id="example-title" className="text-h4">
                  Website redesign, 3 milestones
                </CardTitle>
                <CardDescription>This is an example of how an agreement reads. It is not real data.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <StatusPill kind="agreement" status="Active" />
                  <span className="text-body-sm text-muted-foreground">
                    Locked: <EthAmount wei={1_500_000_000_000_000_000n} size="sm" />
                  </span>
                </div>
                <Stepper
                  aria-label="Example milestones"
                  steps={[
                    { label: "Wireframes", state: "complete", description: "Approved by the approver", meta: <EthAmount wei={300_000_000_000_000_000n} size="sm" /> },
                    { label: "Visual design", state: "current", description: "Evidence submitted, in review", meta: <EthAmount wei={700_000_000_000_000_000n} size="sm" /> },
                    { label: "Launch", state: "upcoming", description: "Due in 3 weeks", meta: <EthAmount wei={500_000_000_000_000_000n} size="sm" /> },
                  ]}
                />
              </CardContent>
            </Card>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
          <h2 className="text-h2">How escrow works</h2>
          <p className="mt-3 max-w-2xl text-muted-foreground">
            One agreement, a few clear steps. Each step is a transaction you confirm in your own wallet.
          </p>
          <ol className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="rounded-xl border border-border bg-card p-5 shadow-xs">
                <span className="flex size-9 items-center justify-center rounded-full bg-secondary font-display text-h4 text-secondary-foreground">
                  {i + 1}
                </span>
                <h3 className="mt-4 font-sans text-h4 font-semibold">{s.title}</h3>
                <p className="mt-1.5 text-body-sm text-muted-foreground">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Benefits */}
        <section id="benefits" className="border-y border-border bg-secondary">
          <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
            <h2 className="text-h2">Why use an escrow contract</h2>
            <div className="mt-10 grid gap-5 sm:grid-cols-2">
              {BENEFITS.map(({ icon: Icon, title, body }) => (
                <div key={title} className="flex gap-4 rounded-xl border border-border bg-card p-5">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <div>
                    <h3 className="font-sans text-h4 font-semibold">{title}</h3>
                    <p className="mt-1 text-body-sm text-muted-foreground">{body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Trust model */}
        <section id="trust" className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
          <h2 className="text-h2">What you are trusting</h2>
          <div className="mt-6 space-y-4">
            <Banner tone="info" title="Level 1 uses authorized human approval, not automatic verification">
              {LEVEL1_EXPLANATION}
            </Banner>
          </div>
          <div className="mt-8 grid gap-5 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-h4">
                  <ShieldCheck className="size-5 text-success" aria-hidden />
                  The contracts guarantee
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="list-disc space-y-2 pl-5 text-body-sm">
                  <li>Deposited funds can only reach the funder or the recipient of that agreement, for a rule-defined reason.</li>
                  <li>Only the named approver can approve or reject, and only inside its window.</li>
                  <li>Deadlines and timeouts are enforced by code, and withdrawals are never blocked.</li>
                  <li>Evidence fingerprints and decisions are permanent and time-stamped.</li>
                </ul>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-h4">
                  <UserCheck className="size-5 text-warning" aria-hidden />
                  You still rely on people
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="list-disc space-y-2 pl-5 text-body-sm">
                  <li>The approver and arbitrator being fair and competent. You choose them, together.</li>
                  <li>Evidence being genuine. The chain proves what was submitted, not that it is true.</li>
                  <li>Evidence files staying available on IPFS. The app warns you if they cannot be retrieved or no longer match.</li>
                  <li>Your own wallet security.</li>
                </ul>
              </CardContent>
            </Card>
          </div>
          <p className="mt-8 flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-body-sm">
            <ScrollText className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
            <span>
              <strong className="font-semibold">MilestoneX is not a freelance marketplace.</strong> There are no job listings, profiles, bidding,
              ratings or messaging. You bring your own counterparty and agree the terms; the contract only holds and releases the money.
            </span>
          </p>
        </section>

        {/* CTA */}
        <section className="border-t border-border bg-card">
          <div className="mx-auto flex w-full max-w-6xl flex-col items-start gap-5 px-4 py-14 sm:px-6 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-h3">Ready to try it on a test network?</h2>
              <p className="mt-2 text-muted-foreground">Connect a wallet to create or review an agreement. Test ETH only.</p>
            </div>
            <Link href="/agreements/new" className={buttonVariants({ size: "lg" })}>
              Create an agreement
              <ArrowRight aria-hidden />
            </Link>
          </div>
        </section>
      </main>
      <footer className="border-t border-border bg-background">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-body-sm text-muted-foreground sm:px-6">
          <Logo />
          <p className="flex items-center gap-2">
            <FileCheck2 className="size-4" aria-hidden />
            University course project. Test networks and test ETH only.
          </p>
          <Link href="/design-system" className="underline underline-offset-4">
            Design system
          </Link>
        </div>
      </footer>
    </>
  );
}
