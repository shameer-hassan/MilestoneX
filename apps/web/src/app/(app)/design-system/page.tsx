import type { Metadata } from "next";
import { FilePlus2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress, ProgressIndicator, ProgressLabel, ProgressTrack, ProgressValue } from "@/components/ui/progress";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AddressChip } from "@/components/mx/address-chip";
import { Banner } from "@/components/mx/banner";
import { EmptyState } from "@/components/mx/empty-state";
import { EthAmount } from "@/components/mx/eth-amount";
import { NetworkBanner } from "@/components/mx/network-banner";
import { Stepper } from "@/components/mx/stepper";
import { StatusPill } from "@/components/mx/status-pill";
import { TX_STATES, TxStatus } from "@/components/mx/tx-status";
import { WalletButton } from "@/components/mx/wallet-button";
import { AGREEMENT_STATUSES, DISPUTE_STATUSES, MILESTONE_STATUSES } from "@/lib/status";
import { TOKENS, contrastRatio } from "@/lib/contrast";
import { FormDemo, OverlayDemo, TabsDemo } from "./showcase-interactive";

export const metadata: Metadata = {
  title: "Design system",
  robots: { index: false, follow: false },
};

const DEMO_ADDRESS = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"; // public Hardhat test account #1
const DEMO_HASH = "0x5f2d9b1c0a7e43d8b6f19c2e7a8d4035b1c6e9f2a7d3048c5b1e6f9a2d7c3b84";

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="scroll-mt-24 space-y-5">
      <div>
        <h2 id={id} className="text-h3">
          {title}
        </h2>
        {description ? <p className="mt-1 max-w-2xl text-body-sm text-muted-foreground">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

type Pair = { name: string; fg: keyof typeof TOKENS; bg: keyof typeof TOKENS; use: string; min: number };
const PAIRS: Pair[] = [
  { name: "Body text", fg: "ink", bg: "cream", use: "Default text on page background", min: 4.5 },
  { name: "Body text on white", fg: "ink", bg: "white", use: "Text on cards", min: 4.5 },
  { name: "Muted text", fg: "mutedText", bg: "cream", use: "Secondary text (--mx-muted-text)", min: 4.5 },
  { name: "Muted text on white", fg: "mutedText", bg: "white", use: "Secondary text on cards", min: 4.5 },
  { name: "Muted text on sand", fg: "mutedText", bg: "sand", use: "Secondary text on soft fills", min: 4.5 },
  { name: "Primary button text", fg: "white", bg: "brown", use: "Label on primary button", min: 4.5 },
  { name: "Primary hover", fg: "white", bg: "brownHover", use: "Label on hovered primary", min: 4.5 },
  { name: "Focus ring", fg: "brown", bg: "cream", use: "2 px focus outline vs page (UI >= 3:1)", min: 3 },
  { name: "Input border", fg: "inputBorder", bg: "white", use: "Form control boundary (UI >= 3:1)", min: 3 },
  { name: "Success", fg: "success", bg: "successSoft", use: "Status text on its tint", min: 4.5 },
  { name: "Warning", fg: "warning", bg: "warningSoft", use: "Status text on its tint", min: 4.5 },
  { name: "Danger", fg: "danger", bg: "dangerSoft", use: "Status text on its tint", min: 4.5 },
  { name: "Info", fg: "info", bg: "infoSoft", use: "Status text on its tint", min: 4.5 },
  { name: "Old muted #82756B", fg: "muted", bg: "cream", use: "Decoration only: fails AA for text", min: 4.5 },
  { name: "Bronze #B48A64", fg: "bronze", bg: "cream", use: "Decoration only: never text or sole indicator", min: 3 },
];

const SWATCHES: { name: string; value: string; token: string }[] = [
  { name: "White", value: TOKENS.white, token: "--mx-white" },
  { name: "Cream (page)", value: TOKENS.cream, token: "--mx-cream" },
  { name: "Sand", value: TOKENS.sand, token: "--mx-sand" },
  { name: "Tan (borders)", value: TOKENS.tan, token: "--mx-tan" },
  { name: "Bronze", value: TOKENS.bronze, token: "--mx-bronze" },
  { name: "Brown (primary)", value: TOKENS.brown, token: "--mx-brown" },
  { name: "Ink (text)", value: TOKENS.ink, token: "--mx-ink" },
  { name: "Muted text", value: TOKENS.mutedText, token: "--mx-muted-text" },
  { name: "Success", value: TOKENS.success, token: "--mx-success" },
  { name: "Warning", value: TOKENS.warning, token: "--mx-warning" },
  { name: "Danger", value: TOKENS.danger, token: "--mx-danger" },
  { name: "Info", value: TOKENS.info, token: "--mx-info" },
];

export default function DesignSystemPage() {
  return (
    <div className="max-w-5xl space-y-14">
      <header className="space-y-3">
        <h1 className="text-h1">Design system</h1>
        <p className="max-w-2xl text-muted-foreground">
          Every component and state used by MilestoneX. All data on this page is <strong>demonstration data</strong>: no contract, wallet or
          indexer is connected.
        </p>
        <Banner tone="info" title="Demonstration data">
          Addresses, hashes, amounts and statuses below are invented examples (the address is a public Hardhat test account).
        </Banner>
        <nav aria-label="On this page" className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm">
          {[
            ["colors", "Colors"],
            ["type", "Typography"],
            ["buttons", "Buttons"],
            ["forms", "Forms"],
            ["status", "Status"],
            ["timeline", "Timeline"],
            ["surfaces", "Cards & tables"],
            ["overlays", "Overlays & toasts"],
            ["feedback", "Feedback"],
            ["tx", "Transactions"],
            ["web3", "Web3 primitives"],
            ["states", "Empty & loading"],
          ].map(([id, label]) => (
            <a key={id} href={`#${id}`} className="underline underline-offset-4">
              {label}
            </a>
          ))}
        </nav>
      </header>

      <Section id="colors" title="Colors and contrast" description="Contrast ratios are computed with the WCAG 2.x formula from the live token values.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {SWATCHES.map((s) => (
            <div key={s.token} className="overflow-hidden rounded-xl border border-border bg-card">
              <div className="h-14 border-b border-border" style={{ background: s.value }} aria-hidden />
              <div className="p-3 text-body-sm">
                <p className="font-medium">{s.name}</p>
                <p className="font-mono text-caption text-muted-foreground">
                  {s.value.toUpperCase()} · {s.token}
                </p>
              </div>
            </div>
          ))}
        </div>
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <Table>
            <TableCaption className="sr-only">Contrast ratios of token pairs</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Pair</TableHead>
                <TableHead>Used for</TableHead>
                <TableHead className="text-right">Ratio</TableHead>
                <TableHead>Required</TableHead>
                <TableHead>Result</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {PAIRS.map((p) => {
                const ratio = contrastRatio(TOKENS[p.fg], TOKENS[p.bg]);
                const pass = ratio >= p.min;
                return (
                  <TableRow key={p.name}>
                    <TableCell className="font-medium">{p.name}</TableCell>
                    <TableCell className="whitespace-normal text-muted-foreground">{p.use}</TableCell>
                    <TableCell className="text-right tabular-nums">{ratio.toFixed(2)}:1</TableCell>
                    <TableCell className="tabular-nums">{p.min}:1</TableCell>
                    <TableCell>{pass ? "Pass" : "Fails (not used for text)"}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </Section>

      <Section id="type" title="Typography" description="Fraunces (display serif) for headings, Geist for interface text, Geist Mono for hashes. All self-hosted.">
        <div className="space-y-3 rounded-xl border border-border bg-card p-6">
          <p className="font-display text-display">Display 56</p>
          <p className="font-display text-h1">Heading 1 · 40</p>
          <p className="font-display text-h2">Heading 2 · 30</p>
          <p className="font-display text-h3">Heading 3 · 22</p>
          <p className="text-h4 font-semibold">Heading 4 · 18 (Geist)</p>
          <p className="text-lead text-muted-foreground">Lead paragraph 19: used for introductions.</p>
          <p className="text-body">Body 16: the default reading size for most content.</p>
          <p className="text-body-sm text-muted-foreground">Body small 14: secondary text, table cells, hints.</p>
          <p className="text-caption text-muted-foreground">Caption 12: labels and fine print.</p>
          <p className="font-mono text-body-sm break-all">0x70997970C51812dc3A010C7d01b50e0d17dc79C8 (mono)</p>
        </div>
      </Section>

      <Section id="buttons" title="Buttons" description="Primary, secondary, outline, ghost, destructive and link. Minimum height 40 px; large 48 px.">
        <div className="space-y-5 rounded-xl border border-border bg-card p-6">
          <div className="flex flex-wrap items-center gap-3">
            <Button>Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="destructive">Destructive</Button>
            <Button variant="link">Link button</Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm">Small</Button>
            <Button>Default</Button>
            <Button size="lg">Large</Button>
            <Button size="icon" aria-label="Add milestone">
              <Plus aria-hidden />
            </Button>
            <Button>
              <FilePlus2 aria-hidden /> With icon
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled>Disabled</Button>
            <Button loading>Loading</Button>
            <Button variant="outline" loading>
              Confirming…
            </Button>
          </div>
        </div>
      </Section>

      <Section id="forms" title="Form controls" description="Label, input, textarea and select with hint and error text wired through aria-describedby.">
        <Card>
          <CardContent>
            <FormDemo />
          </CardContent>
        </Card>
      </Section>

      <Section id="status" title="Status pills" description="Icon plus text; colour is never the only signal. Hover for the description.">
        <div className="grid gap-5 md:grid-cols-3">
          <Card size="sm">
            <CardHeader>
              <CardTitle>Agreement</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {AGREEMENT_STATUSES.map((s) => (
                <StatusPill key={s} kind="agreement" status={s} />
              ))}
            </CardContent>
          </Card>
          <Card size="sm">
            <CardHeader>
              <CardTitle>Milestone</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {MILESTONE_STATUSES.map((s) => (
                <StatusPill key={s} kind="milestone" status={s} />
              ))}
            </CardContent>
          </Card>
          <Card size="sm">
            <CardHeader>
              <CardTitle>Dispute</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {DISPUTE_STATUSES.map((s) => (
                <StatusPill key={s} kind="dispute" status={s} />
              ))}
              <StatusPill kind="milestone" status="SomethingNew" />
            </CardContent>
          </Card>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-body-sm text-muted-foreground">Small size:</span>
          <StatusPill kind="milestone" status="Submitted" size="sm" />
          <StatusPill kind="milestone" status="Approved" size="sm" />
          <Badge variant="secondary">Generic badge</Badge>
        </div>
      </Section>

      <Section id="timeline" title="Progress and stepper" description="Agreement lifecycle and milestone timeline. State is exposed to screen readers as text.">
        <div className="grid gap-5 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Milestones (demonstration)</CardTitle>
            </CardHeader>
            <CardContent>
              <Stepper
                aria-label="Milestone timeline"
                steps={[
                  { label: "Wireframes", state: "complete", description: "Approved", meta: <EthAmount wei={300_000_000_000_000_000n} size="sm" /> },
                  { label: "Visual design", state: "current", description: "In review", meta: <EthAmount wei={700_000_000_000_000_000n} size="sm" /> },
                  { label: "Build", state: "error", description: "Rejected: needs changes", meta: <EthAmount wei={900_000_000_000_000_000n} size="sm" /> },
                  { label: "Launch", state: "upcoming", description: "Not started", meta: <EthAmount wei={100_000_000_000_000_000n} size="sm" /> },
                ]}
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Funds progress</CardTitle>
              <CardDescription>Released versus locked (demonstration).</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <Progress value={42}>
                <div className="flex w-full items-center justify-between text-body-sm">
                  <ProgressLabel>Released</ProgressLabel>
                  <ProgressValue />
                </div>
                <ProgressTrack>
                  <ProgressIndicator />
                </ProgressTrack>
              </Progress>
              <Stepper
                aria-label="Agreement lifecycle"
                steps={[
                  { label: "Proposed", state: "complete" },
                  { label: "Accepted", state: "complete" },
                  { label: "Funded and active", state: "current" },
                  { label: "Completed", state: "upcoming" },
                ]}
              />
            </CardContent>
          </Card>
        </div>
      </Section>

      <Section id="surfaces" title="Cards, tables and tabs">
        <div className="grid gap-5 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Agreement #12 (demo)</CardTitle>
              <CardDescription>Website redesign · 3 milestones</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between">
                <StatusPill kind="agreement" status="Active" />
                <EthAmount wei={1_500_000_000_000_000_000n} size="lg" />
              </div>
              <Separator />
              <div className="flex flex-wrap gap-2">
                <AddressChip label="Funder" address={DEMO_ADDRESS} />
              </div>
            </CardContent>
            <CardFooter className="gap-2">
              <Button size="sm">Open</Button>
              <Button size="sm" variant="outline">
                Share link
              </Button>
            </CardFooter>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Tabs</CardTitle>
            </CardHeader>
            <CardContent>
              <TabsDemo />
            </CardContent>
          </Card>
        </div>
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <Table>
            <TableCaption>Milestones table (demonstration data)</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>#</TableHead>
                <TableHead>Milestone</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Due</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[
                ["1", "Wireframes", "Approved", "12 Dec 2026", 300_000_000_000_000_000n],
                ["2", "Visual design", "Submitted", "02 Jan 2027", 700_000_000_000_000_000n],
                ["3", "Launch", "Pending", "30 Jan 2027", 500_000_000_000_000_000n],
              ].map(([n, name, status, due, wei]) => (
                <TableRow key={String(n)}>
                  <TableCell>{n as string}</TableCell>
                  <TableCell className="font-medium">{name as string}</TableCell>
                  <TableCell>
                    <StatusPill kind="milestone" status={status as string} size="sm" />
                  </TableCell>
                  <TableCell>{due as string}</TableCell>
                  <TableCell className="text-right">
                    <EthAmount wei={wei as bigint} size="sm" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Section>

      <Section id="overlays" title="Dialog, dropdown, tooltip and toasts" description="Keyboard accessible: Escape closes, focus is trapped in the dialog and restored on close.">
        <div className="rounded-xl border border-border bg-card p-6">
          <OverlayDemo />
        </div>
      </Section>

      <Section id="feedback" title="Banners and alerts">
        <div className="grid gap-3">
          <Banner tone="info" title="Info">Neutral information, such as indexing in progress.</Banner>
          <Banner tone="success" title="Success">Milestone approved. The amount is now claimable.</Banner>
          <Banner tone="warning" title="Warning" action={<Button size="sm" variant="outline">Review</Button>}>
            The review window closes in 2 hours.
          </Banner>
          <Banner tone="danger" title="Error">The transaction could not be sent. Nothing was changed.</Banner>
          <NetworkBanner currentNetwork="Ethereum Mainnet" expectedNetwork="Sepolia" />
          <Alert>
            <AlertTitle>Generic alert (shadcn)</AlertTitle>
            <AlertDescription>Available for inline content where the banner layout is too large.</AlertDescription>
          </Alert>
        </div>
      </Section>

      <Section id="tx" title="Transaction status" description="Presentational only. Each state is a live region so changes are announced.">
        <div className="grid gap-3 md:grid-cols-2">
          {TX_STATES.map((state) => (
            <TxStatus
              key={state}
              state={state}
              hash={state === "pending" || state === "confirmed" || state === "reverted" ? DEMO_HASH : undefined}
              explorerUrl={state === "confirmed" ? `https://sepolia.etherscan.io/tx/${DEMO_HASH}` : undefined}
              reason={state === "reverted" ? "The review window has already closed." : undefined}
            />
          ))}
        </div>
      </Section>

      <Section id="web3" title="Web3 primitives" description="Address chip (copyable), ETH amounts from wei bigints, wallet button states.">
        <div className="space-y-5 rounded-xl border border-border bg-card p-6">
          <div className="flex flex-wrap items-center gap-3">
            <AddressChip address={DEMO_ADDRESS} />
            <AddressChip address={DEMO_ADDRESS} label="Recipient" />
            <AddressChip address={DEMO_ADDRESS} isYou />
          </div>
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
            <EthAmount wei={0n} />
            <EthAmount wei={1n} />
            <EthAmount wei={1_500_000_000_000_000_000n} />
            <EthAmount wei={1234567890123456789012n} />
            <EthAmount wei={2_000_000_000_000_000_000n} size="lg" />
          </div>
          <Separator />
          <div className="flex flex-wrap items-center gap-4">
            <WalletButton status="disconnected" />
            <WalletButton status="connecting" />
            <WalletButton status="connected" address={DEMO_ADDRESS} networkName="Sepolia" onDisconnect={undefined} />
            <WalletButton status="wrong-network" address={DEMO_ADDRESS} networkName="Mainnet" />
          </div>
        </div>
      </Section>

      <Section id="states" title="Empty and loading states">
        <div className="grid gap-5 md:grid-cols-2">
          <EmptyState title="No agreements yet" description="Create your first agreement or ask a counterparty to share a link with you.">
            <Button>
              <FilePlus2 aria-hidden /> Create agreement
            </Button>
          </EmptyState>
          <Card aria-busy="true">
            <CardHeader>
              <Skeleton className="h-5 w-1/2" />
              <Skeleton className="h-4 w-3/4" />
            </CardHeader>
            <CardContent className="space-y-3">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-2/3" />
            </CardContent>
          </Card>
        </div>
      </Section>
    </div>
  );
}
