import { encodeAbiParameters, keccak256, type Address, type Hex } from "viem";

/**
 * Recompute the on-chain `termsHash` (ProjectRegistry.createAgreement):
 *   keccak256(abi.encode(block.chainid, address(registry), agreementId, funder, params, milestones))
 * The accept screen compares this with the stored hash and with the indexer's value (AC-WEB-10: a UI or indexer
 * that shows different terms is detected before the recipient signs).
 */
export type TermsParams = {
  recipient: Address;
  approver: Address;
  arbitrator: Address;
  activationDeadline: bigint;
  reviewWindow: number;
  disputeWindow: number;
  arbitrationWindow: number;
  timeoutRecipientBps: number;
  metadataHash: Hex;
};
export type TermsMilestone = { amount: bigint; dueDate: bigint; specHash: Hex };

const PARAMS_TUPLE = {
  type: "tuple",
  components: [
    { name: "recipient", type: "address" },
    { name: "approver", type: "address" },
    { name: "arbitrator", type: "address" },
    { name: "activationDeadline", type: "uint64" },
    { name: "reviewWindow", type: "uint32" },
    { name: "disputeWindow", type: "uint32" },
    { name: "arbitrationWindow", type: "uint32" },
    { name: "timeoutRecipientBps", type: "uint16" },
    { name: "metadataHash", type: "bytes32" },
  ],
} as const;

const MILESTONES_TUPLE = {
  type: "tuple[]",
  components: [
    { name: "amount", type: "uint256" },
    { name: "dueDate", type: "uint64" },
    { name: "specHash", type: "bytes32" },
  ],
} as const;

export function computeTermsHash(input: {
  chainId: number;
  registry: Address;
  agreementId: bigint;
  funder: Address;
  params: TermsParams;
  milestones: TermsMilestone[];
}): Hex {
  return keccak256(
    encodeAbiParameters(
      [
        { type: "uint256" },
        { type: "address" },
        { type: "uint256" },
        { type: "address" },
        PARAMS_TUPLE,
        MILESTONES_TUPLE,
      ],
      [BigInt(input.chainId), input.registry, input.agreementId, input.funder, input.params, input.milestones],
    ),
  );
}
