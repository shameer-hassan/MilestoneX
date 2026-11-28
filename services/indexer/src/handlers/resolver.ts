// Thin Envio wrappers; all logic lives in ../lib/logic.ts (unit-testable without the Envio runtime).
import { indexer } from "envio";
import * as L from "../lib/logic.js";

indexer.onEvent({ contract: "DisputeResolver", event: "DisputeOpened" }, async ({ event, context }) => {
  await L.onDisputeOpened(event as never, context as never);
});

indexer.onEvent({ contract: "DisputeResolver", event: "DisputeEvidenceSubmitted" }, async ({ event, context }) => {
  await L.onDisputeEvidenceSubmitted(event as never, context as never);
});

indexer.onEvent({ contract: "DisputeResolver", event: "DisputeResolved" }, async ({ event, context }) => {
  await L.onDisputeResolved(event as never, context as never);
});

