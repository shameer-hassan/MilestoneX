import { hashPasswordSync } from "../../src/lib/admin-auth";

export const APP_PORT = 3100;
export const APP_URL = `http://127.0.0.1:${APP_PORT}`;
export const INDEXER_URL = "http://127.0.0.1:8099/v1/graphql"; // nothing listens here

// TEST-ONLY admin credentials for the local E2E server. Obviously fake; the real ones live only in Vercel env vars.
export const E2E_ADMIN_USERNAME = "e2e-test-admin";
export const E2E_ADMIN_PASSWORD = "e2e-test-password-NOT-REAL";
export const E2E_ADMIN_SESSION_SECRET = "e2e-test-only-session-secret-not-real-0000";
export const E2E_ADMIN_PASSWORD_HASH = hashPasswordSync(E2E_ADMIN_PASSWORD, Buffer.from("e2e-test-salt-16"));
