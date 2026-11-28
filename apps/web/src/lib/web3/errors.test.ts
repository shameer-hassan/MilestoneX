import { describe, expect, it } from "vitest";
import { encodeErrorResult, parseEther } from "viem";
import { allErrorsAbi } from "@/contracts";
import { decodeRevertData, ERROR_MESSAGES, humanizeError, isUserRejection, WrongChainError } from "./errors";

describe("contract error decoding (AC-WEB-05)", () => {
  it("WEB-T20: every custom error in the ABIs has a user message", () => {
    const names = [...new Set(allErrorsAbi.map((e) => e.name))];
    expect(names.length).toBeGreaterThan(50);
    expect(names.filter((n) => !ERROR_MESSAGES[n])).toEqual([]);
  });

  it("WEB-T20: every message renders with ABI-shaped arguments without throwing", () => {
    for (const item of allErrorsAbi) {
      const args = item.inputs.map((i) =>
        i.type === "address" ? "0x000000000000000000000000000000000000dEaD" : i.type === "bytes32" ? `0x${"11".repeat(32)}` : 1n,
      );
      const data = encodeErrorResult({ abi: [item], errorName: item.name, args: args as never } as never);
      const h = decodeRevertData(data);
      expect(h.errorName).toBe(item.name);
      expect(h.message.length).toBeGreaterThan(5);
      expect(h.message).not.toMatch(/undefined|NaN|\[object/);
    }
  });

  it("WEB-T21: arguments are interpolated", () => {
    const data = encodeErrorResult({ abi: allErrorsAbi, errorName: "IncorrectFundingAmount", args: [parseEther("1.5"), parseEther("1")] as never } as never);
    const h = decodeRevertData(data);
    expect(h.message).toBe("Send exactly 1.5 ETH (you sent 1 ETH).");
    expect(h.kind).toBe("contract");
  });

  it("ProtocolPaused tells the user that withdrawals still work", () => {
    const data = encodeErrorResult({ abi: allErrorsAbi, errorName: "ProtocolPaused" } as never);
    expect(decodeRevertData(data).message).toMatch(/withdrawals still work/i);
  });

  it("WEB-T22: an unknown selector falls back to a generic message with the raw selector", () => {
    const h = decodeRevertData("0xdeadbeef00000000");
    expect(h.kind).toBe("unknown");
    expect(h.selector).toBe("0xdeadbeef");
    expect(h.message).toContain("0xdeadbeef");
  });

  it("walks nested error causes to find revert data", () => {
    const data = encodeErrorResult({ abi: allErrorsAbi, errorName: "NotApprover", args: ["0x000000000000000000000000000000000000dEaD"] as never } as never);
    const err = Object.assign(new Error("outer"), { cause: Object.assign(new Error("inner"), { data }) });
    expect(humanizeError(err).errorName).toBe("NotApprover");
  });

  it("recognises wallet rejection (EIP-1193 code 4001) and wrong chain", () => {
    expect(isUserRejection({ code: 4001 })).toBe(true);
    expect(humanizeError({ code: 4001 }).kind).toBe("rejected");
    expect(humanizeError(new WrongChainError(11155111, 1)).kind).toBe("wrong-chain");
  });

  it("does not echo untrusted error text into the user message", () => {
    const h = humanizeError(new Error("<img src=x onerror=alert(1)>"));
    expect(h.message).not.toContain("<");
  });
});
