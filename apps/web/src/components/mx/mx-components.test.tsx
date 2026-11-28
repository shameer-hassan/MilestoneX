import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StatusPill } from "./status-pill";
import { AddressChip } from "./address-chip";
import { EthAmount } from "./eth-amount";
import { TX_STATES, TxStatus } from "./tx-status";
import { AGREEMENT_STATUSES, MILESTONE_STATUSES, DISPUTE_STATUSES } from "@/lib/status";

const ADDRESS = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";

describe("StatusPill", () => {
  it("renders icon and visible text for every status (never colour alone)", () => {
    const all = [
      ...AGREEMENT_STATUSES.map((s) => ["agreement", s] as const),
      ...MILESTONE_STATUSES.map((s) => ["milestone", s] as const),
      ...DISPUTE_STATUSES.map((s) => ["dispute", s] as const),
    ];
    for (const [kind, status] of all) {
      const { container, unmount } = render(<StatusPill kind={kind} status={status} />);
      const pill = container.querySelector('[data-slot="status-pill"]')!;
      expect(pill.textContent?.trim().length, `${kind}:${status}`).toBeGreaterThan(0);
      expect(pill.querySelector("svg")).not.toBeNull();
      expect(pill.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
      unmount();
    }
  });

  it("uses the tone from the mapping", () => {
    const { container } = render(<StatusPill kind="milestone" status="Approved" />);
    expect(container.querySelector("[data-tone]")!.getAttribute("data-tone")).toBe("success");
    expect(screen.getByText("Approved")).toBeInTheDocument();
  });

  it("falls back to a neutral Unknown pill", () => {
    const { container } = render(<StatusPill kind="milestone" status="Weird" />);
    expect(screen.getByText("Unknown")).toBeInTheDocument();
    expect(container.querySelector("[data-tone]")!.getAttribute("data-tone")).toBe("neutral");
  });
});

describe("AddressChip", () => {
  it("shows a shortened address and exposes the full value to assistive tech", () => {
    render(<AddressChip address={ADDRESS} />);
    expect(screen.getByText("0x7099…79C8")).toBeInTheDocument();
    expect(screen.getByText(ADDRESS, { selector: ".sr-only" })).toBeInTheDocument();
  });

  it("copies the full address and announces it", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<AddressChip address={ADDRESS} isYou />);
    expect(screen.getByText("you")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /copy address/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(ADDRESS));
    await waitFor(() => expect(screen.getByRole("button", { name: "Address copied" })).toBeInTheDocument());
    expect(screen.getByText("Address copied to clipboard")).toBeInTheDocument();
  });

  it("does not crash when the clipboard is unavailable", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
      configurable: true,
    });
    render(<AddressChip address={ADDRESS} />);
    fireEvent.click(screen.getByRole("button", { name: /copy address/i }));
    await waitFor(() => expect(screen.getByRole("button", { name: /copy address/i })).toBeInTheDocument());
  });
});

describe("EthAmount", () => {
  it("formats wei as ETH and keeps exact value in the title", () => {
    const { container } = render(<EthAmount wei={1_500_000_000_000_000_000n} />);
    expect(screen.getByText("1.5")).toBeInTheDocument();
    expect(screen.getByText("ETH")).toBeInTheDocument();
    expect(container.querySelector("[data-slot='eth-amount']")!.getAttribute("title")).toBe(
      "1.5 ETH (1500000000000000000 wei)"
    );
  });

  it("shows less-than for dust", () => {
    render(<EthAmount wei={1n} />);
    expect(screen.getByText("<0.0001")).toBeInTheDocument();
  });
});

describe("TxStatus", () => {
  it("renders a live-region message for every state", () => {
    const titles: Record<string, string> = {
      idle: "Ready",
      "awaiting-signature": "Waiting for your wallet",
      pending: "Transaction pending",
      confirmed: "Transaction confirmed",
      rejected: "Request cancelled",
      reverted: "Transaction failed",
    };
    for (const state of TX_STATES) {
      const { unmount } = render(<TxStatus state={state} />);
      const region = screen.getByRole("status");
      expect(region.getAttribute("data-state")).toBe(state);
      expect(region.getAttribute("aria-live")).toBe("polite");
      expect(screen.getByText(titles[state])).toBeInTheDocument();
      unmount();
    }
  });

  it("shows the hash, an external explorer link and the revert reason", () => {
    const hash = "0x5f2d9b1c0a7e43d8b6f19c2e7a8d4035b1c6e9f2a7d3048c5b1e6f9a2d7c3b84";
    render(<TxStatus state="reverted" hash={hash} explorerUrl={`https://example.invalid/tx/${hash}`} reason="The review window has already closed." />);
    expect(screen.getByText("The review window has already closed.")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /view on explorer/i });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(screen.getByTitle(hash)).toBeInTheDocument();
  });

  it("omits hash and link when not provided", () => {
    render(<TxStatus state="awaiting-signature" />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByText(/Hash/)).toBeNull();
  });
});
