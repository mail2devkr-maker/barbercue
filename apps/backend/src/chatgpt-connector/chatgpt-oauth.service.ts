import { HttpStatus, Injectable } from '@nestjs/common';
import { createHash, createHmac, randomBytes } from 'crypto';
import { Role, UserStatus, type ChatGptConnectionDto } from '@barbercue/shared';
import { z } from 'zod';
import { AppException } from '../common/exceptions/app.exception';
import { PrismaService } from '../prisma/prisma.service';
import {
  CHATGPT_SCOPE,
  chatGptConfig,
  isChatGptRedirect,
  safeEqual,
  sha256Hex,
  type ChatGptConfig,
} from './chatgpt-config';

const CODE_TTL_MS = 5 * 60_000;
export const ACCESS_TTL_SECONDS = 60 * 60;
/** A connection ends after this long without use. */
const REFRESH_TTL_MS = 90 * 24 * 60 * 60_000;

/** An OAuth protocol error, returned in the exact shape RFC 6749 asks for. */
export class OAuthError extends Error {
  constructor(
    readonly error: string,
    readonly description: string,
    readonly status = 400,
  ) {
    super(description);
  }
}

const requestSchema = z.object({
  redirectUri: z.string().max(400).refine(isChatGptRedirect),
  codeChallenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  state: z.string().max(2000).optional(),
});
type ApprovalRequest = z.infer<typeof requestSchema>;

export interface ConnectorSession {
  grantId: string;
  userId: string;
}

const one = (value: unknown): string | undefined =>
  typeof value === 'string' && value ? value : undefined;

/**
 * OAuth 2.1 for one fixed client (ChatGPT): authorization code + PKCE S256, confidential client.
 * The person approving is a PLATFORM_ADMIN already signed in to the admin portal (password and
 * authenticator), so this service never sees a password. Codes and refresh tokens are stored hashed.
 */
@Injectable()
export class ChatGptOAuthService {
  constructor(private readonly prisma: PrismaService) {}

  config(): ChatGptConfig {
    const config = chatGptConfig();
    if (!config)
      throw new AppException('NOT_FOUND', 'Not found.', HttpStatus.NOT_FOUND);
    return config;
  }

  authorizationServerMetadata() {
    const { origin } = this.config();
    return {
      issuer: origin,
      authorization_endpoint: `${origin}/api/v1/chatgpt/authorize`,
      token_endpoint: `${origin}/api/v1/chatgpt/token`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: [
        'client_secret_basic',
        'client_secret_post',
      ],
      scopes_supported: [CHATGPT_SCOPE],
      authorization_response_iss_parameter_supported: true,
    };
  }

  protectedResourceMetadata() {
    const { origin, resource } = this.config();
    return {
      resource,
      authorization_servers: [origin],
      scopes_supported: [CHATGPT_SCOPE],
      bearer_methods_supported: ['header'],
      resource_name: 'FastQue Admin',
    };
  }

  /** Where the browser goes next: the approval page, or back to ChatGPT with an error. */
  authorize(query: Record<string, unknown>): string {
    const config = this.config();
    const redirectUri = one(query.redirect_uri);
    // Until both are known to be good, nothing may be redirected anywhere.
    if (one(query.client_id) !== config.clientId)
      throw new OAuthError('invalid_client', 'Unknown client_id.', 401);
    if (!redirectUri || !isChatGptRedirect(redirectUri))
      throw new OAuthError(
        'invalid_request',
        'This redirect_uri is not allowed.',
      );

    const state = one(query.state);
    const fail = (error: string, description: string) =>
      this.back(config, redirectUri, state, {
        error,
        error_description: description,
      });
    if (query.response_type !== 'code')
      return fail(
        'unsupported_response_type',
        'Only response_type=code is supported.',
      );
    if (query.code_challenge_method !== 'S256')
      return fail('invalid_request', 'PKCE with S256 is required.');
    if (query.resource !== undefined && query.resource !== config.resource)
      return fail('invalid_target', 'Unknown resource.');
    const scopes = (one(query.scope) ?? CHATGPT_SCOPE)
      .split(' ')
      .filter(Boolean);
    if (scopes.some((s) => s !== CHATGPT_SCOPE))
      return fail('invalid_scope', `Only ${CHATGPT_SCOPE} is available.`);
    const request = requestSchema.safeParse({
      redirectUri,
      codeChallenge: query.code_challenge,
      state,
    });
    if (!request.success)
      return fail('invalid_request', 'The authorization request is not valid.');

    // In the path, not the query: the admin login's return address keeps only the path.
    const blob = Buffer.from(JSON.stringify(request.data)).toString(
      'base64url',
    );
    return `${config.origin}/dashboard/admin/chatgpt/approve/${blob}`;
  }

  /** The admin's answer. The request is checked again: it travelled through the browser. */
  async decide(
    userId: string,
    blob: string,
    approve: boolean,
  ): Promise<string> {
    const config = this.config();
    const request = this.readRequest(blob);
    if (!approve)
      return this.back(config, request.redirectUri, request.state, {
        error: 'access_denied',
        error_description: 'The administrator declined.',
      });
    const code = randomBytes(32).toString('base64url');
    const now = Date.now();
    const grant = await this.prisma.chatGptConnectorGrant.create({
      data: {
        userId,
        redirectUri: request.redirectUri,
        codeChallenge: request.codeChallenge,
        codeHash: sha256Hex(code),
        codeExpiresAt: new Date(now + CODE_TTL_MS),
        expiresAt: new Date(now + REFRESH_TTL_MS),
      },
    });
    await this.audit(userId, 'CHATGPT_CONNECTOR_APPROVED', grant.id);
    return this.back(config, request.redirectUri, request.state, { code });
  }

  async token(
    authorization: string | undefined,
    body: Record<string, unknown>,
  ) {
    const config = this.config();
    this.checkClient(config, authorization, body);
    if (body.resource !== undefined && body.resource !== config.resource)
      throw new OAuthError('invalid_target', 'Unknown resource.');
    if (body.grant_type === 'authorization_code')
      return this.exchange(config, body);
    if (body.grant_type === 'refresh_token') return this.refresh(config, body);
    throw new OAuthError('unsupported_grant_type', 'Unsupported grant_type.');
  }

  /** Checks an access token, and that its owner is still an active platform admin. */
  async authenticate(
    token: string | undefined,
  ): Promise<ConnectorSession | null> {
    const config = this.config();
    const [prefix, grantId, exp, signature, ...extra] = (token ?? '').split(
      '.',
    );
    if (prefix !== 'fqc' || !grantId || !exp || !signature || extra.length)
      return null;
    if (!safeEqual(signature, this.sign(config, grantId, exp))) return null;
    if (!(Number(exp) * 1000 > Date.now())) return null;
    const grant = await this.liveGrant({ id: grantId });
    return grant ? { grantId: grant.id, userId: grant.userId } : null;
  }

  async list(): Promise<ChatGptConnectionDto[]> {
    this.config();
    const rows = await this.prisma.chatGptConnectorGrant.findMany({
      where: {
        revokedAt: null,
        refreshHash: { not: null },
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { user: { select: { email: true } } },
    });
    return rows.map((r) => ({
      id: r.id,
      approvedBy: r.user.email,
      createdAt: r.createdAt.toISOString(),
      lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
    }));
  }

  async disconnect(userId: string, id: string): Promise<void> {
    const { count } = await this.prisma.chatGptConnectorGrant.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count) await this.audit(userId, 'CHATGPT_CONNECTOR_DISCONNECTED', id);
  }

  async recordUse(session: ConnectorSession, tool: string, args: object) {
    const now = new Date();
    await Promise.all([
      this.prisma.chatGptConnectorGrant.update({
        where: { id: session.grantId },
        data: {
          lastUsedAt: now,
          expiresAt: new Date(now.getTime() + REFRESH_TTL_MS),
        },
      }),
      this.audit(session.userId, 'CHATGPT_CONNECTOR_READ', session.grantId, {
        tool,
        args,
      }),
    ]);
  }

  // ---- internals ------------------------------------------------------------------------------

  private async exchange(config: ChatGptConfig, body: Record<string, unknown>) {
    const invalid = () =>
      new OAuthError('invalid_grant', 'The code is not valid or has expired.');
    const code = one(body.code);
    const verifier = one(body.code_verifier);
    if (!code || !verifier) throw invalid();
    const grant = await this.prisma.chatGptConnectorGrant.findUnique({
      where: { codeHash: sha256Hex(code) },
    });
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    if (
      !grant ||
      grant.redirectUri !== one(body.redirect_uri) ||
      !safeEqual(challenge, grant.codeChallenge)
    )
      throw invalid();
    const refreshToken = randomBytes(48).toString('base64url');
    // Atomic single use: only one request can move the code from unused to used.
    const { count } = await this.prisma.chatGptConnectorGrant.updateMany({
      where: {
        id: grant.id,
        codeUsedAt: null,
        revokedAt: null,
        codeExpiresAt: { gt: new Date() },
      },
      data: { codeUsedAt: new Date(), refreshHash: sha256Hex(refreshToken) },
    });
    if (count === 0) {
      // A code presented twice may have been copied: end whatever it produced (RFC 6749, 4.1.2).
      if (grant.codeUsedAt)
        await this.prisma.chatGptConnectorGrant.updateMany({
          where: { id: grant.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      throw invalid();
    }
    if (!(await this.liveGrant({ id: grant.id }))) throw invalid();
    return this.tokens(config, grant.id, refreshToken);
  }

  /** Not rotated: the client is confidential, so a refresh token is useless without its secret. */
  private async refresh(config: ChatGptConfig, body: Record<string, unknown>) {
    const token = one(body.refresh_token);
    const grant = token
      ? await this.liveGrant({ refreshHash: sha256Hex(token) })
      : null;
    if (!token || !grant)
      throw new OAuthError('invalid_grant', 'This connection has ended.');
    return this.tokens(config, grant.id, token);
  }

  private tokens(config: ChatGptConfig, grantId: string, refreshToken: string) {
    const exp = String(Math.floor(Date.now() / 1000) + ACCESS_TTL_SECONDS);
    return {
      access_token: `fqc.${grantId}.${exp}.${this.sign(config, grantId, exp)}`,
      token_type: 'Bearer',
      expires_in: ACCESS_TTL_SECONDS,
      refresh_token: refreshToken,
      scope: CHATGPT_SCOPE,
    };
  }

  private sign(config: ChatGptConfig, grantId: string, exp: string) {
    return createHmac('sha256', config.signingKey)
      .update(`${config.resource}\n${grantId}\n${exp}`)
      .digest('base64url');
  }

  private liveGrant(where: { id: string } | { refreshHash: string }) {
    return this.prisma.chatGptConnectorGrant.findFirst({
      where: {
        ...where,
        revokedAt: null,
        refreshHash: 'refreshHash' in where ? where.refreshHash : { not: null },
        expiresAt: { gt: new Date() },
        user: {
          status: UserStatus.ACTIVE,
          roles: { some: { role: Role.PLATFORM_ADMIN, salonId: null } },
        },
      },
    });
  }

  private checkClient(
    config: ChatGptConfig,
    authorization: string | undefined,
    body: Record<string, unknown>,
  ) {
    let id = one(body.client_id);
    let secret = one(body.client_secret);
    const basic = /^Basic ([A-Za-z0-9+/=]+)$/i.exec(authorization ?? '');
    if (basic) {
      const [user, ...rest] = Buffer.from(basic[1], 'base64')
        .toString('utf8')
        .split(':');
      try {
        id = decodeURIComponent(user);
        secret = decodeURIComponent(rest.join(':'));
      } catch {
        id = undefined;
      }
    }
    const good =
      safeEqual(id ?? '', config.clientId) &&
      safeEqual(sha256Hex(secret ?? ''), config.secretHash);
    if (!good)
      throw new OAuthError(
        'invalid_client',
        'Client authentication failed.',
        401,
      );
  }

  private readRequest(blob: string): ApprovalRequest {
    try {
      return requestSchema.parse(
        JSON.parse(Buffer.from(blob, 'base64url').toString('utf8')),
      );
    } catch {
      throw new AppException(
        'INVALID_CHATGPT_REQUEST',
        'This request is not valid. Start again from ChatGPT.',
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  private back(
    config: ChatGptConfig,
    redirectUri: string,
    state: string | undefined,
    params: Record<string, string>,
  ) {
    const url = new URL(redirectUri);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    if (state !== undefined) url.searchParams.set('state', state);
    url.searchParams.set('iss', config.origin);
    return url.toString();
  }

  private audit(
    userId: string,
    action: string,
    entityId: string,
    metadata?: object,
  ) {
    return this.prisma.auditLog.create({
      data: {
        actorUserId: userId,
        action,
        entityType: 'ChatGptConnectorGrant',
        entityId,
        ...(metadata ? { metadata } : {}),
      },
    });
  }
}
