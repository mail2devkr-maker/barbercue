import { Injectable } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerRequest } from '@nestjs/throttler';

/** Pages our own website may read from one route in a minute, for all of its visitors together. */
export const WEBSITE_READS_PER_MINUTE = 600;

interface ReadRequest {
  method: string;
  headers: Record<string, string | string[] | undefined>;
  socket: { remoteAddress?: string };
}

const PRIVATE_NETWORK =
  /^(f[cd][0-9a-f]{2}:|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/i;

/**
 * True for a public page the website's server is building. That call comes over Railway's private
 * network and names no visitor. Everything a visitor sends, directly or through the website, passes
 * the public edge, which always writes X-Forwarded-For, so nobody outside can look like this.
 */
export function isWebsiteServerRead(req: ReadRequest): boolean {
  const h = req.headers;
  return (
    (req.method === 'GET' || req.method === 'HEAD') &&
    !h['x-forwarded-for'] &&
    !h['x-real-ip'] &&
    !h.authorization &&
    !h.cookie &&
    PRIVATE_NETWORK.test(
      (req.socket.remoteAddress ?? '').replace(/^::ffff:/i, ''),
    )
  );
}

/**
 * The usual limit per visitor, with more room for the website's own server. All its page views share
 * one address: on 26 Dec 2026 a crawler opened more than 60 pages of a kind in a minute, and every
 * visitor got an error page until the block ended.
 */
@Injectable()
export class WebsiteThrottlerGuard extends ThrottlerGuard {
  protected handleRequest(props: ThrottlerRequest): Promise<boolean> {
    const { req } = this.getRequestResponse(props.context);
    return super.handleRequest(
      isWebsiteServerRead(req as unknown as ReadRequest)
        ? { ...props, limit: Math.max(props.limit, WEBSITE_READS_PER_MINUTE) }
        : props,
    );
  }
}
