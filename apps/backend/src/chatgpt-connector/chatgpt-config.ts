import { createHash, hkdfSync, timingSafeEqual } from 'crypto';

/** The only permission this connector has. There is no write scope. */
export const CHATGPT_SCOPE = 'admin.reports.read';

export interface ChatGptConfig {
  /** OAuth issuer: the public website origin, e.g. https://fastque.com */
  origin: string;
  /** The MCP endpoint, also the OAuth resource identifier. */
  resource: string;
  clientId: string;
  secretHash: string;
  /** Signs access tokens. Changes with the client secret, so replacing the secret ends every connection. */
  signingKey: Buffer;
}

export const sha256Hex = (value: string) =>
  createHash('sha256').update(value).digest('hex');

export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(
    createHash('sha256').update(a).digest(),
    createHash('sha256').update(b).digest(),
  );
}

/** Null (connector off, every route answers 404) unless all settings are present and valid. */
export function chatGptConfig(
  env: NodeJS.ProcessEnv = process.env,
): ChatGptConfig | null {
  const clientId = env.CHATGPT_CONNECTOR_CLIENT_ID?.trim();
  const secretHash =
    env.CHATGPT_CONNECTOR_CLIENT_SECRET_SHA256?.trim().toLowerCase();
  const url = env.CHATGPT_CONNECTOR_PUBLIC_ORIGIN?.trim();
  if (!clientId || !secretHash || !url || !env.JWT_ACCESS_SECRET) return null;
  if (!/^[0-9a-f]{64}$/.test(secretHash)) return null;
  let origin: string;
  try {
    const parsed = new URL(url);
    const local = parsed.hostname === 'localhost';
    if (parsed.protocol !== 'https:' && !local) return null;
    origin = parsed.origin;
  } catch {
    return null;
  }
  return {
    origin,
    resource: `${origin}/api/v1/chatgpt/mcp`,
    clientId,
    secretHash,
    signingKey: Buffer.from(
      hkdfSync(
        'sha256',
        env.JWT_ACCESS_SECRET,
        secretHash,
        'chatgpt-connector-access',
        32,
      ),
    ),
  };
}

/** Authorization codes are only ever sent to ChatGPT's own callback addresses. */
export function isChatGptRedirect(uri: string): boolean {
  return (
    uri === 'https://chatgpt.com/connector_platform_oauth_redirect' ||
    /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{1,200}$/.test(uri)
  );
}
