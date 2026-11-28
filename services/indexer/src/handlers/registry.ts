// Thin Envio wrappers; all logic lives in ../lib/logic.ts (unit-testable without the Envio runtime).
import { indexer } from "envio";
import * as L from "../lib/logic.js";

indexer.onEvent({ contract: "ProjectRegistry", event: "AgreementCreated" }, async ({ event, context }) => {
  await L.onAgreementCreated(event as never, context as never);
});

indexer.onEvent({ contract: "ProjectRegistry", event: "MilestoneDefined" }, async ({ event, context }) => {
  await L.onMilestoneDefined(event as never, context as never);
});

indexer.onEvent({ contract: "ProjectRegistry", event: "AgreementAccepted" }, async ({ event, context }) => {
  await L.onAgreementAccepted(event as never, context as never);
});

indexer.onEvent({ contract: "ProjectRegistry", event: "AgreementActivated" }, async ({ event, context }) => {
  await L.onAgreementActivated(event as never, context as never);
});

indexer.onEvent({ contract: "ProjectRegistry", event: "AgreementCancelled" }, async ({ event, context }) => {
  await L.onAgreementCancelled(event as never, context as never);
});

indexer.onEvent({ contract: "ProjectRegistry", event: "AgreementCompleted" }, async ({ event, context }) => {
  await L.onAgreementCompleted(event as never, context as never);
});

indexer.onEvent({ contract: "ProjectRegistry", event: "EscrowSet" }, async ({ event, context }) => {
  await L.onEscrowSet(event as never, context as never);
});

