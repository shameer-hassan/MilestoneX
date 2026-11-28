// Thin Envio wrappers; all logic lives in ../lib/logic.ts (unit-testable without the Envio runtime).
import { indexer } from "envio";
import * as L from "../lib/logic.js";

indexer.onEvent({ contract: "EscrowGovernance", event: "RoleGranted" }, async ({ event, context }) => {
  await L.onRoleGranted(event as never, context as never);
});

indexer.onEvent({ contract: "EscrowGovernance", event: "RoleRevoked" }, async ({ event, context }) => {
  await L.onRoleRevoked(event as never, context as never);
});

indexer.onEvent({ contract: "EscrowGovernance", event: "Paused" }, async ({ event, context }) => {
  await L.onPaused(event as never, context as never);
});

indexer.onEvent({ contract: "EscrowGovernance", event: "Unpaused" }, async ({ event, context }) => {
  await L.onUnpaused(event as never, context as never);
});

