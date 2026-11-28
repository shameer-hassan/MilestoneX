// SERVER ONLY. Never import from client components: it reads PINATA_JWT.
import { randomBytes } from "node:crypto";
import { PinataSDK } from "pinata";
import { NonceStore, RateLimiter } from "./auth";
import type { Pinner } from "./upload";
import { normalizeGatewayHost } from "./verify";

type Singletons = { nonces: NonceStore; limiter: RateLimiter };
const g = globalThis as unknown as { __mxIpfs?: Singletons };
export const singletons: Singletons = (g.__mxIpfs ??= { nonces: new NonceStore(), limiter: new RateLimiter() });

export const randomNonce = () => randomBytes(16).toString("hex");

export const chainId = () => Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? "11155111");

export const gatewayHost = () => normalizeGatewayHost(process.env.PINATA_GATEWAY);

/** Returns null when server env is missing (route answers 500 with a generic message and logs the cause name only). */
export function createPinner(): Pinner | null {
  const jwt = process.env.PINATA_JWT;
  const gateway = gatewayHost();
  if (!jwt || !gateway) return null;
  const sdk = new PinataSDK({ pinataJwt: jwt, pinataGateway: gateway });
  return {
    async pin(file, meta) {
      const r = await sdk.upload.public.file(file, { metadata: { name: meta.name, keyvalues: meta.keyvalues } });
      return { cid: r.cid, size: r.size };
    },
  };
}
