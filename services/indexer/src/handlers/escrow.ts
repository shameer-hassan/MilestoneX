// Thin Envio wrappers; all logic lives in ../lib/logic.ts (unit-testable without the Envio runtime).
import { indexer } from "envio";
import * as L from "../lib/logic.js";

indexer.onEvent({ contract: "MilestoneEscrow", event: "EscrowFunded" }, async ({ event, context }) => {
  await L.onEscrowFunded(event as never, context as never);
});

indexer.onEvent({ contract: "MilestoneEscrow", event: "MilestoneSubmitted" }, async ({ event, context }) => {
  await L.onMilestoneSubmitted(event as never, context as never);
});

indexer.onEvent({ contract: "MilestoneEscrow", event: "MilestoneApproved" }, async ({ event, context }) => {
  await L.onMilestoneApproved(event as never, context as never);
});

indexer.onEvent({ contract: "MilestoneEscrow", event: "MilestoneRejected" }, async ({ event, context }) => {
  await L.onMilestoneRejected(event as never, context as never);
});

indexer.onEvent({ contract: "MilestoneEscrow", event: "MilestoneRefunded" }, async ({ event, context }) => {
  await L.onMilestoneRefunded(event as never, context as never);
});

indexer.onEvent({ contract: "MilestoneEscrow", event: "MilestoneDisputed" }, async ({ event, context }) => {
  await L.onMilestoneDisputed(event as never, context as never);
});

indexer.onEvent({ contract: "MilestoneEscrow", event: "MilestoneSettled" }, async ({ event, context }) => {
  await L.onMilestoneSettled(event as never, context as never);
});

indexer.onEvent({ contract: "MilestoneEscrow", event: "FundsCredited" }, async ({ event, context }) => {
  await L.onFundsCredited(event as never, context as never);
});

indexer.onEvent({ contract: "MilestoneEscrow", event: "PaymentClaimed" }, async ({ event, context }) => {
  await L.onPaymentClaimed(event as never, context as never);
});

indexer.onEvent({ contract: "MilestoneEscrow", event: "RefundClaimed" }, async ({ event, context }) => {
  await L.onRefundClaimed(event as never, context as never);
});

indexer.onEvent({ contract: "MilestoneEscrow", event: "DisputeResolverSet" }, async ({ event, context }) => {
  await L.onDisputeResolverSet(event as never, context as never);
});

indexer.onEvent({ contract: "MilestoneEscrow", event: "SurplusSwept" }, async ({ event, context }) => {
  await L.onSurplusSwept(event as never, context as never);
});

