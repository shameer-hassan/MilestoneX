// Typed GraphQL documents for the MilestoneX indexer (Envio HyperIndex + Hasura), AC-IDX-07.
// Conventions: entity names are root fields, `_by_pk` for primary-key lookups, `where` / `order_by` / `limit` / `offset`
// with `_eq` style operators. Addresses are stored lower-case, so callers pass them through `lcAddress`.
// Every ordering ends in a unique key so limit/offset pages are deterministic.
import type { z, ZodType } from "zod";
import * as S from "./schemas";

/** Tiny tag: returns the document unchanged (keeps editor GraphQL highlighting, no codegen). */
export const gql = (strings: TemplateStringsArray, ...values: string[]): string =>
  strings.reduce((acc, s, i) => acc + s + (values[i] ?? ""), "").trim();

export interface TypedQuery<V, R> {
  readonly name: string;
  readonly query: string;
  readonly schema: ZodType<R, unknown>;
  /** Phantom field carrying the variables type (never set at runtime). */
  readonly _vars?: V;
}
function defineQuery<V, R>(name: string, query: string, schema: ZodType<R, unknown>): TypedQuery<V, R> {
  return { name, query, schema };
}

export const lcAddress = (a: string): string => a.toLowerCase();
export const DEFAULT_PAGE = 50;
export type Page = { limit: number; offset: number };

const AGREEMENT_SUMMARY = gql`
  id funder recipient approver arbitrator status accepted funded totalAmount milestoneCount activationDeadline createdAt
  fundedAmount lockedAmount releasedToRecipient creditedToFunder paymentsClaimed refundsClaimed completedAt cancelledAt cancelReason`;

const AGREEMENT_FULL = gql`
  ${AGREEMENT_SUMMARY}
  reviewWindow disputeWindow arbitrationWindow timeoutRecipientBps metadataHash termsHash createdBlock createdTxHash
  acceptedAt fundedAt activatedAt cancelledBy`;

const TX = "timestamp blockNumber txHash";

// ---- agreements ---------------------------------------------------------------------------------------------------

/** Dashboard: every agreement where the address is funder, recipient, approver or arbitrator. */
export const AGREEMENTS_BY_PARTICIPANT = defineQuery<{ address: string } & Page, z.output<typeof S.agreementsResponse>>(
  "AgreementsByParticipant",
  gql`query AgreementsByParticipant($address: String!, $limit: Int!, $offset: Int!) {
    Agreement(
      where: { _or: [{ funder: { _eq: $address } }, { recipient: { _eq: $address } }, { approver: { _eq: $address } }, { arbitrator: { _eq: $address } }] }
      order_by: [{ createdBlock: desc }, { id: desc }]
      limit: $limit
      offset: $offset
    ) { ${AGREEMENT_SUMMARY} }
  }`,
  S.agreementsResponse,
);

export type AgreementRole = "funder" | "recipient" | "approver" | "arbitrator";
/** Role-filtered list (for example "my agreements as recipient"). */
export function agreementsByRole(role: AgreementRole) {
  return defineQuery<{ address: string } & Page, z.output<typeof S.agreementsResponse>>(
    `AgreementsBy_${role}`,
    gql`query AgreementsBy_${role}($address: String!, $limit: Int!, $offset: Int!) {
      Agreement(where: { ${role}: { _eq: $address } }, order_by: [{ createdBlock: desc }, { id: desc }], limit: $limit, offset: $offset) { ${AGREEMENT_SUMMARY} }
    }`,
    S.agreementsResponse,
  );
}

/** Agreement detail: terms, milestones (with evidence and rejections), disputes (with evidence), credits and claims. */
export const AGREEMENT_DETAIL = defineQuery<{ id: string }, z.output<typeof S.agreementDetailResponse>>(
  "AgreementDetail",
  gql`query AgreementDetail($id: String!) {
    Agreement_by_pk(id: $id) {
      ${AGREEMENT_FULL}
      milestones(order_by: [{ milestoneId: asc }]) {
        id milestoneId amount dueDate specHash status submissionCount lastActionAt latestEvidenceHash latestEvidenceURI
        latestReasonHash latestReasonURI approvedAmount autoApproved approvedBy refundedAmount settledToRecipient settledToFunder settledByTimeout
        evidence(order_by: [{ blockNumber: asc }, { id: asc }]) { id submitter evidenceHash evidenceURI submissionCount ${TX} }
        rejections(order_by: [{ blockNumber: asc }, { id: asc }]) { id approver reasonHash reasonURI ${TX} }
      }
      disputes(order_by: [{ id: asc }]) {
        id openedBy amount deadline reasonHash reasonURI status openedAt evidenceCount resolvedAt resolvedBy recipientAmount funderAmount
        byTimeout rulingHash rulingURI
        milestone { id milestoneId }
        evidence(order_by: [{ sequence: asc }]) { id party evidenceHash evidenceURI sequence ${TX} }
      }
      credits(order_by: [{ blockNumber: asc }, { id: asc }]) { id agreementLevel account amount reason ${TX} milestone { milestoneId } }
      claims(order_by: [{ blockNumber: asc }, { id: asc }]) { id kind claimant to amount ${TX} }
    }
  }`,
  S.agreementDetailResponse,
);

// ---- timeline / events --------------------------------------------------------------------------------------------

const EVENT_FIELDS = "id type actor txHash blockNumber logIndex timestamp chainId agreement { id }";

/** Agreement timeline, oldest first (block, logIndex), paginated. */
export const EVENTS_BY_AGREEMENT = defineQuery<{ agreementId: string } & Page, z.output<typeof S.eventsResponse>>(
  "EventsByAgreement",
  gql`query EventsByAgreement($agreementId: String!, $limit: Int!, $offset: Int!) {
    EventLog(where: { agreement_id: { _eq: $agreementId } }, order_by: [{ blockNumber: asc }, { logIndex: asc }], limit: $limit, offset: $offset) { ${EVENT_FIELDS} }
  }`,
  S.eventsResponse,
);

/** Activity history for an address (history page), newest first. */
export const EVENTS_BY_ACTOR = defineQuery<{ actor: string } & Page, z.output<typeof S.eventsResponse>>(
  "EventsByActor",
  gql`query EventsByActor($actor: String!, $limit: Int!, $offset: Int!) {
    EventLog(where: { actor: { _eq: $actor } }, order_by: [{ blockNumber: desc }, { logIndex: desc }], limit: $limit, offset: $offset) { ${EVENT_FIELDS} }
  }`,
  S.eventsResponse,
);

// ---- disputes -----------------------------------------------------------------------------------------------------

const DISPUTE_FIELDS = `id openedBy amount deadline reasonHash reasonURI status openedAt evidenceCount resolvedAt resolvedBy recipientAmount funderAmount
  byTimeout rulingHash rulingURI milestone { id milestoneId } agreement { id funder recipient approver arbitrator status }`;

/** Disputes the address participates in (opener, funder or recipient). */
export const DISPUTES_BY_PARTICIPANT = defineQuery<{ address: string } & Page, z.output<typeof S.disputesResponse>>(
  "DisputesByParticipant",
  gql`query DisputesByParticipant($address: String!, $limit: Int!, $offset: Int!) {
    Dispute(
      where: { _or: [{ openedBy: { _eq: $address } }, { agreement: { funder: { _eq: $address } } }, { agreement: { recipient: { _eq: $address } } }] }
      order_by: [{ openedAt: desc }, { id: desc }]
      limit: $limit
      offset: $offset
    ) { ${DISPUTE_FIELDS} }
  }`,
  S.disputesResponse,
);

/** Arbitrator queue: disputes on agreements naming this arbitrator, filtered by status ("Open" and/or "Resolved"). */
export const DISPUTES_FOR_ARBITRATOR = defineQuery<
  { arbitrator: string; statuses: Array<"Open" | "Resolved"> } & Page,
  z.output<typeof S.disputesResponse>
>(
  "DisputesForArbitrator",
  gql`query DisputesForArbitrator($arbitrator: String!, $statuses: [DisputeStatus!]!, $limit: Int!, $offset: Int!) {
    Dispute(
      where: { agreement: { arbitrator: { _eq: $arbitrator } }, status: { _in: $statuses } }
      order_by: [{ deadline: asc }, { id: asc }]
      limit: $limit
      offset: $offset
    ) { ${DISPUTE_FIELDS} }
  }`,
  S.disputesResponse,
);

// ---- balances -----------------------------------------------------------------------------------------------------

/** Indexed claimable balance of one account in one agreement. Display only: the UI re-reads `claimable` on-chain (XR-1). */
export const CLAIMABLE_BALANCE = defineQuery<{ balanceId: string }, z.output<typeof S.claimableResponse>>(
  "ClaimableBalance",
  gql`query ClaimableBalance($balanceId: String!) {
    Balance_by_pk(id: $balanceId) { id account claimableIndexed agreement { id status } }
  }`,
  S.claimableResponse,
);
/** Balance id convention used by the indexer: `${agreementId}-${lower-case account}`. */
export const balanceId = (agreementId: string | bigint, account: string) => `${agreementId}-${lcAddress(account)}`;

/** Every positive claimable balance of an account (claim page). */
export const BALANCES_BY_ACCOUNT = defineQuery<{ account: string } & Page, z.output<typeof S.balancesResponse>>(
  "BalancesByAccount",
  gql`query BalancesByAccount($account: String!, $limit: Int!, $offset: Int!) {
    Balance(where: { account: { _eq: $account }, claimableIndexed: { _gt: 0 } }, order_by: [{ id: asc }], limit: $limit, offset: $offset) {
      id account claimableIndexed agreement { id status }
    }
  }`,
  S.balancesResponse,
);

// ---- protocol / governance / status -------------------------------------------------------------------------------

export const PROTOCOL_STATE = defineQuery<Record<string, never>, z.output<typeof S.protocolStateResponse>>(
  "ProtocolState",
  gql`query ProtocolState {
    ProtocolState_by_pk(id: "protocol") { id escrow disputeResolver paused pausedAt pausedBy unpausedAt unpausedBy surplusSweptTotal lastSurplusSweptTo }
  }`,
  S.protocolStateResponse,
);

export const APPROVED_ARBITRATORS = defineQuery<Page, z.output<typeof S.arbitratorsResponse>>(
  "ApprovedArbitrators",
  gql`query ApprovedArbitrators($limit: Int!, $offset: Int!) {
    ArbitratorRole(where: { isActive: { _eq: true } }, order_by: [{ id: asc }], limit: $limit, offset: $offset) {
      id isActive grantedAt grantedBy revokedAt revokedBy
    }
  }`,
  S.arbitratorsResponse,
);

/** Indexer progress (Envio built-in `chain_metadata`): compare `latest_processed_block` with the receipt block (AC-IDX-12). */
export const INDEXER_STATUS = defineQuery<{ chainId: number }, z.output<typeof S.indexerStatusResponse>>(
  "IndexerStatus",
  gql`query IndexerStatus($chainId: Int!) {
    chain_metadata(where: { chain_id: { _eq: $chainId } }) {
      chain_id start_block block_height latest_processed_block num_events_processed is_hyper_sync timestamp_caught_up_to_head_or_endblock
    }
  }`,
  S.indexerStatusResponse,
);

/** Every document (role-filtered ones expanded), used by the schema-compile test. */
export const ALL_QUERIES: ReadonlyArray<Pick<TypedQuery<unknown, unknown>, "name" | "query">> = [
  AGREEMENTS_BY_PARTICIPANT, agreementsByRole("funder"), agreementsByRole("recipient"), agreementsByRole("approver"),
  agreementsByRole("arbitrator"), AGREEMENT_DETAIL, EVENTS_BY_AGREEMENT, EVENTS_BY_ACTOR, DISPUTES_BY_PARTICIPANT,
  DISPUTES_FOR_ARBITRATOR, CLAIMABLE_BALANCE, BALANCES_BY_ACCOUNT, PROTOCOL_STATE, APPROVED_ARBITRATORS, INDEXER_STATUS,
];
