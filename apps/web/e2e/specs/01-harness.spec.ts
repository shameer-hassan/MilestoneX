import { test, expect } from "../fixtures";
import { addressOf, createAgreement, getAgreement, increaseTime, latest, publicClient, rpc } from "../lib/chain";

// AC-E2E-01 / E2E-T01: harness self-test (connect, read chain id, advance time, fresh state per test).
test.describe("E2E-T01 harness", () => {
  test("connects the mock wallet, reads the chain id and shows the connected account", async ({ app, wallet }) => {
    await app.goto("/dashboard");
    await app.connect("funder");
    expect(await publicClient.getChainId()).toBe(31337);
    const id = await app.page.evaluate(() => (window as unknown as { ethereum: { request: (a: { method: string }) => Promise<string> } }).ethereum.request({ method: "eth_chainId" }));
    expect(id).toBe("0x7a69");
    await expect(app.tid("wallet-connected").first()).toContainText(addressOf("funder").slice(2, 6));
    expect(wallet.requests).toContain("eth_requestAccounts");
  });

  test("advances chain time deterministically with evm_increaseTime", async () => {
    const before = (await latest()).timestamp;
    await increaseTime(3600);
    const after = (await latest()).timestamp;
    expect(after - before).toBeGreaterThanOrEqual(3600n);
    expect(after - before).toBeLessThan(3620n);
  });

  test("each test starts from a fresh chain snapshot (state from the previous test is gone)", async () => {
    // Test order is deterministic (one worker): the previous test advanced time by an hour and created nothing.
    const id = await createAgreement();
    expect(id).toBe(1n); // agreement counter restarted: the snapshot was reverted
    expect((await getAgreement(id)).totalAmount).toBeGreaterThan(0n);
    const block = Number(await rpc<string>("eth_blockNumber"));
    expect(block).toBeGreaterThan(0);
  });
});
