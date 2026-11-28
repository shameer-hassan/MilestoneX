import * as React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const net = vi.hoisted(() => ({
  value: { connected: false, canWrite: false, wrongNetwork: false, expectedChainName: "Sepolia", address: undefined as string | undefined },
}));
vi.mock("@/hooks/use-app-chain", () => ({ useAppChain: () => net.value }));
vi.mock("@/hooks/use-tx", () => ({
  useTx: () => ({ state: { phase: "idle" }, run: vi.fn(), reset: vi.fn(), retryReceipt: vi.fn(), busy: false }),
}));

import { TxDialog } from "./tx-dialog";
import { describeConnectError } from "./wallet-control";
import { validateClaimDestination } from "./claim-controls";
import { validateFiles } from "./document-fields";
import { ErrorState, ListSkeleton, StateBoundary } from "@/components/mx/state-boundary";
import { EvidenceItem } from "@/components/mx/evidence-item";
import { FundsBar, LifecycleTrack, MilestoneTrack } from "@/components/mx/progress-visuals";
import { Timeline } from "@/components/mx/timeline";
import { Countdown } from "@/components/mx/countdown";
import { readLocalTxs, upsertLocalTx } from "@/lib/web3/tx-store";
import { readDocUri, saveDocUri } from "@/lib/doc-store";

const hash = (c: string) => `0x${c.repeat(32)}`;
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

beforeEach(() => {
  net.value = { connected: false, canWrite: false, wrongNetwork: false, expectedChainName: "Sepolia", address: undefined };
  localStorage.clear();
});

describe("TxDialog gating (AC-WEB-03, AC-WEB-16)", () => {
  const props = { testId: "action-x", label: "Approve", buildRequest: async () => ({ contract: "escrow" as const, functionName: "x", label: "x" }) };
  it("is disabled with a reason when the wallet is not connected", () => {
    render(<TxDialog {...props} />);
    expect(screen.getByTestId("action-x")).toBeDisabled();
    expect(screen.getByText(/connect your wallet/i)).toBeInTheDocument();
  });
  it("is disabled with a switch hint on the wrong network (WEB-T09)", () => {
    net.value = { ...net.value, connected: true, wrongNetwork: true, canWrite: false };
    render(<TxDialog {...props} />);
    expect(screen.getByTestId("action-x")).toBeDisabled();
    expect(screen.getByText(/switch your wallet to Sepolia/i)).toBeInTheDocument();
  });
  it("shows the action-specific reason (WEB-T44) and stays disabled", () => {
    net.value = { ...net.value, connected: true, canWrite: true };
    render(<TxDialog {...props} disabledReason="The review window has closed." />);
    expect(screen.getByTestId("action-x")).toBeDisabled();
    expect(screen.getByTestId("action-x-reason")).toHaveTextContent("The review window has closed.");
  });
  it("opens a dialog with confirm and cancel when enabled", async () => {
    net.value = { ...net.value, connected: true, canWrite: true };
    render(<TxDialog {...props} title="Approve milestone 1" />);
    await userEvent.click(screen.getByTestId("action-x"));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByTestId("action-x-confirm")).toBeEnabled();
    expect(screen.getByText("Approve milestone 1")).toBeInTheDocument();
  });
  it("keeps confirm disabled while the form is invalid", async () => {
    net.value = { ...net.value, connected: true, canWrite: true };
    render(<TxDialog {...props} canSubmit={false} />);
    await userEvent.click(screen.getByTestId("action-x"));
    expect(await screen.findByTestId("action-x-confirm")).toBeDisabled();
  });
});

describe("wallet and claim helpers", () => {
  it("WEB-T03/T04: connect errors map to the required messages", () => {
    expect(describeConnectError({ name: "ProviderNotFoundError" }).installLink).toBe(true);
    expect(describeConnectError({ name: "ProviderNotFoundError" }).message).toMatch(/no wallet found/i);
    expect(describeConnectError({ code: 4001 }).message).toBe("Connection cancelled.");
    expect(describeConnectError({ code: -32002 }).message).toMatch(/check your wallet/i);
    expect(describeConnectError(new Error("x")).message).toMatch(/could not connect/i);
  });
  it("WEB-T48: claimTo rejects the zero address, malformed and own addresses", () => {
    const self = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
    expect(validateClaimDestination("0x0000000000000000000000000000000000000000").ok).toBe(false);
    expect(validateClaimDestination("").ok).toBe(false);
    expect(validateClaimDestination("0x123").ok).toBe(false);
    expect(validateClaimDestination(self, self).ok).toBe(false);
    const r = validateClaimDestination("0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC", self);
    expect(r.ok && r.address).toBe("0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC");
  });
  it("evidence file pre-checks mirror the server limits (AC-IPFS-02)", () => {
    const f = (name: string, type: string, size: number) => Object.defineProperty(new File(["x"], name, { type }), "size", { value: size });
    expect(validateFiles([f("a.pdf", "application/pdf", 10)])).toBeUndefined();
    expect(validateFiles([f("a.exe", "application/x-msdownload", 10)])).toMatch(/not allowed/);
    expect(validateFiles([f("big.pdf", "application/pdf", 11 * 1024 * 1024)])).toMatch(/10 MB/);
    expect(validateFiles(Array.from({ length: 6 }, (_, i) => f(`${i}.pdf`, "application/pdf", 5)))).toMatch(/at most 5/);
  });
});

describe("shared state components (AC-WEB-15, WEB-T58)", () => {
  it("StateBoundary renders loading, error with retry, empty and content", async () => {
    const retry = vi.fn();
    const { rerender } = render(<StateBoundary isPending loading={<ListSkeleton />}><p>content</p></StateBoundary>);
    expect(screen.getByTestId("loading-skeleton")).toBeInTheDocument();
    rerender(<StateBoundary isPending={false} isError error={new Error("boom")} onRetry={retry}><p>content</p></StateBoundary>);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    await userEvent.click(screen.getByTestId("retry"));
    expect(retry).toHaveBeenCalledOnce();
    expect(screen.getByText("Technical details")).toBeInTheDocument();
    rerender(<StateBoundary isPending={false} isEmpty empty={<p>nothing here</p>}><p>content</p></StateBoundary>);
    expect(screen.getByText("nothing here")).toBeInTheDocument();
    rerender(<StateBoundary isPending={false}><p>content</p></StateBoundary>);
    expect(screen.getByText("content")).toBeInTheDocument();
  });
  it("ErrorState escapes untrusted text (no HTML injection)", () => {
    render(<ErrorState error={new Error("<b data-x>bold</b>")} />);
    expect(document.querySelector("b[data-x]")).toBeNull();
  });
});

describe("progress visuals", () => {
  it("MilestoneTrack describes each milestone in text and counts settled ones", () => {
    render(<MilestoneTrack milestones={[{ id: 0, amount: 5n, status: "Approved" }, { id: 1, amount: 5n, status: "Submitted" }]} />);
    expect(screen.getByText("1 of 2 milestones settled")).toBeInTheDocument();
    expect(screen.getByRole("img")).toHaveAttribute("aria-label", expect.stringContaining("Milestone 2: Submitted"));
  });
  it("FundsBar shows funded, released, returned and locked amounts", () => {
    render(<FundsBar funded={10n ** 18n} released={4n * 10n ** 17n} refunded={0n} locked={6n * 10n ** 17n} />);
    expect(screen.getByTestId("funds-released")).toHaveTextContent("0.4");
    expect(screen.getByTestId("funds-locked")).toHaveTextContent("0.6");
  });
  it("LifecycleTrack marks reached steps and the cancelled state", () => {
    const { rerender } = render(<LifecycleTrack status="Funded" accepted={false} funded />);
    expect(screen.getByText(/Accepted/).closest("li")).toHaveAttribute("aria-current", "step");
    rerender(<LifecycleTrack status="Cancelled" accepted={false} funded={false} />);
    expect(screen.getByText(/Cancelled before activation/)).toBeInTheDocument();
  });
  it("Timeline lists events with labels, block timestamps and the current account marker", () => {
    render(<Timeline you="0x00000000000000000000000000000000000000a1" events={[
      { id: "1", type: "AgreementCreated", actor: "0x00000000000000000000000000000000000000a1", txHash: hash("a"), blockNumber: 5n, timestamp: 1_700_000_000n },
      { id: "2", type: "SomethingNew", actor: null, txHash: hash("b"), blockNumber: 6n, timestamp: 1_700_000_100n },
    ]} />);
    expect(screen.getAllByTestId("timeline-event")).toHaveLength(2);
    expect(screen.getByText("Agreement created")).toBeInTheDocument();
    expect(screen.getByText(/\(you\)/)).toBeInTheDocument();
    expect(screen.getByText("SomethingNew")).toBeInTheDocument();
  });
  it("Countdown hides the ticking text from assistive tech and keeps the exact time readable", () => {
    render(<Countdown label="Review window closes" target={2_000n} now={1_000n} />);
    expect(screen.getByText(/in 16m 40s/).closest("span")).toHaveAttribute("aria-hidden", "true");
    expect(document.querySelector("time")).toHaveAttribute("datetime");
  });
});

describe("EvidenceItem hash verification (AC-IPFS-04, WEB-T35)", () => {
  const cid = "bafkreigzpqlsqhag4hnuhnj3w6wiugq5v2euuqghvbjsykd6k7wtm237aa";
  const run = (status: string) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ json: async () => ({ status }) }));
    render(<QueryClientProvider client={client()}><EvidenceItem title="Submission 1" uri={`ipfs://${cid}`} hash={hash("8a")} /></QueryClientProvider>);
  };
  it("shows verified", async () => {
    run("verified");
    await waitFor(() => expect(screen.getByTestId("verify-state")).toHaveAttribute("data-state", "verified"));
    expect(screen.getByText("Hash verified")).toBeInTheDocument();
  });
  it("warns on a mismatch and offers a recheck", async () => {
    run("mismatch");
    await waitFor(() => expect(screen.getByTestId("verify-state")).toHaveAttribute("data-state", "mismatch"));
    expect(screen.getByText(/Do not rely on it/)).toBeInTheDocument();
  });
  it("links to the gateway with noopener and never embeds content", async () => {
    run("unavailable");
    const link = await screen.findByRole("link", { name: /opens public IPFS gateway/i });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(document.querySelector("iframe, img, object, embed")).toBeNull();
  });
});

describe("browser stores", () => {
  const acct = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
  it("keeps the last 20 transactions per account (AC-WEB-04)", () => {
    for (let i = 0; i < 25; i++) {
      upsertLocalTx(31337, acct, { hash: `0x${i.toString(16).padStart(64, "0")}`, label: `tx ${i}`, chainId: 31337, submittedAt: i, status: "confirmed" });
    }
    const list = readLocalTxs(31337, acct);
    expect(list).toHaveLength(20);
    expect(list[0].label).toBe("tx 24");
    expect(readLocalTxs(31337, "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC")).toEqual([]);
  });
  it("ignores corrupt storage", () => {
    localStorage.setItem(`mx:tx:31337:${acct.toLowerCase()}`, "{not json");
    expect(readLocalTxs(31337, acct)).toEqual([]);
  });
  it("remembers description document links per hash", () => {
    saveDocUri(hash("ab"), "ipfs://bafy");
    expect(readDocUri(hash("AB").toLowerCase())).toBe("ipfs://bafy");
  });
});
