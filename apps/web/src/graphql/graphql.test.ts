import { describe, expect, it } from "vitest";
import { parse, validate } from "graphql";

import { IndexerError, indexerRequest } from "./client";
import * as Q from "./queries";
import * as S from "./schemas";
import { buildHasuraSchema } from "./hasura-schema.testutil";

const schema = buildHasuraSchema();

// ------------------------------------------------------------------------------------------------ IDX-T23
describe("query documents compile against services/indexer/schema.graphql (IDX-T23)", () => {
  it("covers every view the AC lists", () => {
    const names = Q.ALL_QUERIES.map((q) => q.name);
    for (const required of [
      "AgreementsByParticipant", "AgreementsBy_funder", "AgreementsBy_recipient", "AgreementsBy_approver", "AgreementsBy_arbitrator",
      "AgreementDetail", "EventsByAgreement", "EventsByActor", "DisputesByParticipant", "DisputesForArbitrator", "ClaimableBalance",
      "BalancesByAccount", "ProtocolState", "ApprovedArbitrators", "IndexerStatus",
    ]) expect(names).toContain(required);
    expect(new Set(names).size).toBe(names.length);
  });

  it.each(Q.ALL_QUERIES.map((q) => [q.name, q.query] as const))("%s validates against the Hasura-style schema", (name, query) => {
    const doc = parse(query);
    const errors = validate(schema, doc);
    expect(errors.map((e) => e.message)).toEqual([]);
    const op = doc.definitions.find((d) => d.kind === "OperationDefinition");
    expect(op && "name" in op ? op.name?.value : undefined).toBe(name);
  });

  it("the validator really rejects unknown fields, unknown operators and missing arguments", () => {
    const bad = (q: string) => validate(schema, parse(q)).length;
    expect(bad("query { Agreement { notAField } }")).toBeGreaterThan(0);
    expect(bad("query { Agreement(where: { id: { _like: \"1\" } }) { id } }")).toBeGreaterThan(0);
    expect(bad("query { Agreement_by_pk { id } }")).toBeGreaterThan(0);
    expect(bad("query { Nope { id } }")).toBeGreaterThan(0);
    expect(bad("query { Agreement(order_by: [{ createdBlock: sideways }]) { id } }")).toBeGreaterThan(0);
    expect(bad("query { Agreement(limit: 1) { id milestones { milestoneId evidence { evidenceURI } } } }")).toBe(0);
  });

  it("paginated lists order by a unique tail key and take limit/offset", () => {
    for (const q of Q.ALL_QUERIES) {
      if (!/\$limit/.test(q.query)) continue;
      expect(q.query).toMatch(/\$offset/);
      expect(q.query).toMatch(/order_by: \[[^\]]*\{ (id|logIndex): (asc|desc) \}\]/);
    }
  });

  it("helpers lower-case addresses and build balance ids like the indexer", () => {
    expect(Q.lcAddress("0xABCDEF")).toBe("0xabcdef");
    expect(Q.balanceId(7n, "0xAAAaaAaaAaAaAaaAaAAAAAAAAaaaAaAaAaaAaaAa")).toBe("7-0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
  });
});

// ------------------------------------------------------------------------------------------------ fixtures
const A1 = "0x" + "a1".repeat(20);
const A2 = "0x" + "b2".repeat(20);
const A3 = "0x" + "c3".repeat(20);
const A4 = "0x" + "d4".repeat(20);
const H = (n: number) => "0x" + n.toString(16).padStart(64, "0");
const WEI = "1000000000000000000";

const summary = {
  id: "1", funder: A1, recipient: A2, approver: A3, arbitrator: A4, status: "Active", accepted: true, funded: true, totalAmount: WEI,
  milestoneCount: 2, activationDeadline: "1900000000", createdAt: "1800000000", fundedAmount: WEI, lockedAmount: WEI,
  releasedToRecipient: "0", creditedToFunder: "0", paymentsClaimed: "0", refundsClaimed: "0", completedAt: null, cancelledAt: null, cancelReason: null,
};
const tx = { timestamp: "1800000100", blockNumber: "12", txHash: H(9) };
const detail = {
  ...summary, reviewWindow: 86400, disputeWindow: 172800, arbitrationWindow: 259200, timeoutRecipientBps: 5000, metadataHash: H(1),
  termsHash: H(2), createdBlock: "10", createdTxHash: H(3), acceptedAt: "1800000050", fundedAt: "1800000060", activatedAt: "1800000060", cancelledBy: null,
  milestones: [{
    id: "1-0", milestoneId: 0, amount: "500000000000000000", dueDate: "1910000000", specHash: H(4), status: "Submitted", submissionCount: 1,
    lastActionAt: "1800000100", latestEvidenceHash: H(5), latestEvidenceURI: "ipfs://bafy", latestReasonHash: null, latestReasonURI: null,
    approvedAmount: null, autoApproved: null, approvedBy: null, refundedAmount: null, settledToRecipient: null, settledToFunder: null, settledByTimeout: null,
    evidence: [{ id: "31337_12_3", submitter: A2, evidenceHash: H(5), evidenceURI: "ipfs://bafy", submissionCount: 1, ...tx }],
    rejections: [],
  }],
  disputes: [{
    id: "1", openedBy: A2, amount: "500000000000000000", deadline: "1800300000", reasonHash: H(6), reasonURI: "ipfs://r", status: "Open",
    openedAt: "1800000200", evidenceCount: 1, resolvedAt: null, resolvedBy: null, recipientAmount: null, funderAmount: null, byTimeout: null,
    rulingHash: null, rulingURI: null, milestone: { id: "1-0", milestoneId: 0 },
    evidence: [{ id: "31337_13_0", party: A2, evidenceHash: H(7), evidenceURI: "ipfs://d", sequence: 1, ...tx }],
  }],
  credits: [{ id: "31337_14_1", agreementLevel: false, account: A2, amount: "5", reason: "Approval", ...tx, milestone: { milestoneId: 0 } }],
  claims: [{ id: "31337_15_0", kind: "Payment", claimant: A2, to: A2, amount: "5", ...tx }],
};

// ------------------------------------------------------------------------------------------------ IDX-T24
describe("Zod response validation (IDX-T24)", () => {
  it("parses BigInt fields from strings and from safe numbers, yielding bigint", () => {
    const r = S.agreementsResponse.parse({ Agreement: [{ ...summary, totalAmount: 12, createdAt: WEI }] });
    expect(r.Agreement[0].totalAmount).toBe(12n);
    expect(r.Agreement[0].createdAt).toBe(10n ** 18n);
  });
  it("rejects unsafe JSON numbers, fractions and non-numeric strings for BigInt fields", () => {
    for (const bad of [1e21, 1.5, "1.5", "abc", "", null, true]) {
      expect(S.agreementsResponse.safeParse({ Agreement: [{ ...summary, totalAmount: bad }] }).success, String(bad)).toBe(false);
    }
  });
  it("accepts a full agreement detail fixture", () => {
    const r = S.agreementDetailResponse.parse({ Agreement_by_pk: detail });
    expect(r.Agreement_by_pk?.milestones[0].evidence[0].evidenceURI).toBe("ipfs://bafy");
    expect(r.Agreement_by_pk?.disputes[0].evidence[0].sequence).toBe(1);
    expect(S.agreementDetailResponse.parse({ Agreement_by_pk: null }).Agreement_by_pk).toBeNull();
  });
  it("rejects malformed agreements: bad status, upper-case address, missing field, extra-null on non-null", () => {
    const parseAgreements = (a: unknown) => S.agreementsResponse.safeParse({ Agreement: [a] }).success;
    expect(parseAgreements(summary)).toBe(true);
    expect(parseAgreements({ ...summary, status: "Bogus" })).toBe(false);
    expect(parseAgreements({ ...summary, funder: A1.toUpperCase().replace("0X", "0x") })).toBe(false);
    expect(parseAgreements({ ...summary, id: "abc" })).toBe(false);
    const { totalAmount: _drop, ...missing } = summary;
    void _drop;
    expect(parseAgreements(missing)).toBe(false);
    expect(parseAgreements({ ...summary, lockedAmount: null })).toBe(false);
    expect(S.agreementsResponse.safeParse({}).success).toBe(false);
  });
  it("validates the remaining responses", () => {
    expect(S.eventsResponse.safeParse({ EventLog: [{ id: "31337_1_0", type: "AgreementCreated", actor: A1, txHash: H(1), blockNumber: "1", logIndex: 0, timestamp: "5", chainId: 31337, agreement: { id: "1" } }] }).success).toBe(true);
    expect(S.eventsResponse.safeParse({ EventLog: [{ id: "x", type: "Paused", actor: null, txHash: "0x12", blockNumber: "1", logIndex: 0, timestamp: "5", chainId: 1, agreement: null }] }).success).toBe(false);
    expect(S.claimableResponse.parse({ Balance_by_pk: { id: `1-${A2}`, account: A2, claimableIndexed: "42", agreement: { id: "1", status: "Completed" } } }).Balance_by_pk?.claimableIndexed).toBe(42n);
    expect(S.claimableResponse.parse({ Balance_by_pk: null }).Balance_by_pk).toBeNull();
    expect(S.protocolStateResponse.safeParse({ ProtocolState_by_pk: { id: "protocol", escrow: A1, disputeResolver: A2, paused: false, pausedAt: null, pausedBy: null, unpausedAt: null, unpausedBy: null, surplusSweptTotal: "0", lastSurplusSweptTo: null } }).success).toBe(true);
    expect(S.protocolStateResponse.safeParse({ ProtocolState_by_pk: { id: "other", escrow: null, disputeResolver: null, paused: "no", pausedAt: null, pausedBy: null, unpausedAt: null, unpausedBy: null, surplusSweptTotal: "0", lastSurplusSweptTo: null } }).success).toBe(false);
    expect(S.arbitratorsResponse.safeParse({ ArbitratorRole: [{ id: A4, isActive: true, grantedAt: "1", grantedBy: A1, revokedAt: null, revokedBy: null }] }).success).toBe(true);
    expect(S.indexerStatusResponse.safeParse({ chain_metadata: [{ chain_id: 11155111, start_block: 12219987, block_height: 100, latest_processed_block: 90, num_events_processed: 5, is_hyper_sync: true, timestamp_caught_up_to_head_or_endblock: null }] }).success).toBe(true);
    expect(S.indexerStatusResponse.safeParse({ chain_metadata: [{ chain_id: "x" }] }).success).toBe(false);
    expect(S.disputesResponse.safeParse({ Dispute: [{ ...detail.disputes[0], evidence: undefined, agreement: { id: "1", funder: A1, recipient: A2, approver: A3, arbitrator: A4, status: "Active" } }] }).success).toBe(true);
  });
});

// ------------------------------------------------------------------------------------------------ client
const ok = (data: unknown) => new Response(JSON.stringify({ data }), { status: 200, headers: { "content-type": "application/json" } });
const opts = (fetchImpl: typeof fetch, extra: object = {}) => ({ url: "https://indexer.test/v1/graphql", fetchImpl, ...extra });
const vars = { address: A1, limit: 10, offset: 0 };

describe("indexerRequest client", () => {
  it("posts the document with variables and returns validated, typed data", async () => {
    let seen: { url: string; body: Record<string, unknown> } | undefined;
    const f = (async (url: string, init: RequestInit) => {
      seen = { url, body: JSON.parse(init.body as string) };
      return ok({ Agreement: [summary] });
    }) as unknown as typeof fetch;
    const r = await indexerRequest(Q.AGREEMENTS_BY_PARTICIPANT, vars, opts(f));
    expect(r.Agreement[0].totalAmount).toBe(10n ** 18n);
    expect(seen?.url).toBe("https://indexer.test/v1/graphql");
    expect(seen?.body.operationName).toBe("AgreementsByParticipant");
    expect(seen?.body.variables).toEqual(vars);
  });
  const kind = async (p: Promise<unknown>) => p.then(() => "resolved", (e) => (e instanceof IndexerError ? e.kind : "other"));
  it("maps failures to IndexerError kinds", async () => {
    expect(await kind(indexerRequest(Q.PROTOCOL_STATE, {}, { url: "", fetchImpl: (async () => ok({})) as never }))).toBe("not-configured");
    expect(await kind(indexerRequest(Q.PROTOCOL_STATE, {}, opts((async () => { throw new TypeError("fetch failed"); }) as never)))).toBe("network");
    expect(await kind(indexerRequest(Q.PROTOCOL_STATE, {}, opts((async () => new Response("x", { status: 502 })) as never)))).toBe("http");
    expect(await kind(indexerRequest(Q.PROTOCOL_STATE, {}, opts((async () => new Response("<html>", { status: 200 })) as never)))).toBe("invalid-response");
    expect(await kind(indexerRequest(Q.PROTOCOL_STATE, {}, opts((async () => ok({ ProtocolState_by_pk: { id: "nope" } })) as never)))).toBe("invalid-response");
    const gqlErr = new Response(JSON.stringify({ errors: [{ message: "field not found" }] }), { status: 200 });
    const e = await indexerRequest(Q.PROTOCOL_STATE, {}, opts((async () => gqlErr) as never)).catch((x) => x);
    expect(e).toBeInstanceOf(IndexerError);
    expect(e.kind).toBe("graphql");
    expect(e.message).toContain("field not found");
    expect(e.unavailable).toBe(false);
  });
  it("times out and honours caller aborts", async () => {
    const hang = ((_u: string, init: RequestInit) =>
      new Promise((_res, rej) => init.signal?.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))))) as unknown as typeof fetch;
    const t = await indexerRequest(Q.PROTOCOL_STATE, {}, opts(hang, { timeoutMs: 20 })).catch((x) => x);
    expect(t.kind).toBe("timeout");
    expect(t.unavailable).toBe(true);
    const ac = new AbortController();
    const p = indexerRequest(Q.PROTOCOL_STATE, {}, opts(hang, { signal: ac.signal, timeoutMs: 5000 })).catch((x) => x);
    ac.abort();
    expect((await p).kind).toBe("aborted");
  });
});
