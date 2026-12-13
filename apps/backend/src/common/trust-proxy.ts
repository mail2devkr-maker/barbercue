/**
 * How many proxy hops in front of the backend to trust for req.ip (H2). Railway: client ->
 * Railway edge -> service, so X-Forwarded-For is "<client>, <edge>" on both the direct app path
 * and the web (Next proxy) path. See main.ts. TRUST_PROXY_HOPS (0-5) overrides.
 */
export function trustProxyHops(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.TRUST_PROXY_HOPS?.trim();
  if (!raw) return 2;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 5 ? n : 2;
}
