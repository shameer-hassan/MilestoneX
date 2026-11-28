import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { abis, allErrorsAbi, deployments, getContracts } from "./index";

const root = join(__dirname, "../../../../packages/contracts/deployments");
const load = (n: string) => JSON.parse(readFileSync(join(root, `${n}.json`), "utf8"));
const NAMES = { governance: "EscrowGovernance", registry: "ProjectRegistry", escrow: "MilestoneEscrow", resolver: "DisputeResolver" } as const;

describe("generated contract config (WEB-T01)", () => {
  for (const [network, chainId] of [["sepolia", 11155111], ["localhost", 31337]] as const) {
    it(`${network}: generated.ts matches deployments/${network}.json (run pnpm --filter web gen:contracts if this fails)`, () => {
      const d = load(network);
      const c = getContracts(chainId);
      expect(d.chainId).toBe(chainId);
      expect(c.deployBlock).toBe(BigInt(d.deployBlock));
      for (const [key, name] of Object.entries(NAMES)) {
        expect(c[key as keyof typeof NAMES]).toBe(d.contracts[name].address);
        expect(JSON.stringify(abis[key as keyof typeof NAMES])).toBe(JSON.stringify(d.contracts[name].abi));
      }
    });
  }
  it("rejects an unsupported chain", () => {
    expect(() => getContracts(1)).toThrow(/No MilestoneX deployment/);
    expect(Object.keys(deployments).sort()).toEqual(["11155111", "31337"]);
  });
  it("merges the custom errors of all four contracts", () => {
    const names = allErrorsAbi.map((e) => e.name);
    for (const n of ["ProtocolPaused", "IncorrectFundingAmount", "NotArbitrator", "InvalidBps", "ReviewWindowClosed"]) expect(names).toContain(n);
  });
});

describe("no hand-typed addresses in application code (AC-WEB-20)", () => {
  const srcRoot = join(__dirname, "..");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir)) {
      const p = join(dir, e);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(e) && !/\.test\./.test(e) && !p.includes(`${sep}contracts${sep}generated.ts`)) files.push(p);
    }
  };
  walk(srcRoot);
  it("only the generated file, the design-system showcase and the zero-address constants contain 0x + 40 hex", () => {
    const offenders = files
      .filter((f) => /0x[0-9a-fA-F]{40}\b/.test(readFileSync(f, "utf8").replace(/0x0{40}/g, "")))
      .map((f) => relative(srcRoot, f).split(sep).join("/"));
    expect(offenders.filter((f) => !f.includes("design-system") && f !== "components/mx/mx-components.test.tsx")).toEqual([]);
  });
});
