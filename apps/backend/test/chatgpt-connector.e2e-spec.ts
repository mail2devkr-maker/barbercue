import { createHash, randomBytes, randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import request from 'supertest';
import type { App } from 'supertest/types';
import { Role, SessionAudience, UserStatus } from '@barbercue/shared';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { TokenService } from '../src/auth/services/token.service';
import { PrismaService } from '../src/prisma/prisma.service';

/** ChatGPT connector on a DISPOSABLE database: sign-in, access rules and every tool. */
const parsed = (() => {
  try {
    return new URL(process.env.DATABASE_URL ?? '');
  } catch {
    return null;
  }
})();
const DISPOSABLE =
  !!parsed &&
  ['localhost', '127.0.0.1'].includes(parsed.hostname) &&
  parsed.pathname.endsWith('_e2e');
const maybe = DISPOSABLE ? describe : describe.skip;

const ORIGIN = 'https://fastque.example';
const RESOURCE = `${ORIGIN}/api/v1/chatgpt/mcp`;
const CLIENT_ID = 'fastque-chatgpt-test';
const SECRET = randomBytes(32).toString('base64url');
const REDIRECT = 'https://chatgpt.com/connector/oauth/cb_123';
const verifier = randomBytes(32).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');

maybe('ChatGPT connector (e2e, disposable database)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let adminId = '';
  const jwt: Record<string, string> = {};
  const http = () => request(app.getHttpServer());

  const authorize = (over: Record<string, string> = {}) =>
    http().get('/api/v1/chatgpt/authorize').query({
      response_type: 'code',
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      resource: RESOURCE,
      state: 's&1',
      ...over,
    });
  const decide = (who: string, blob: string, approve = true) =>
    http()
      .post('/api/v1/admin/chatgpt/decision')
      .set('Authorization', `Bearer ${jwt[who]}`)
      .send({ request: blob, approve });
  const token = (body: Record<string, string>, secret = SECRET) =>
    http()
      .post('/api/v1/chatgpt/token')
      .type('form')
      .send({ client_id: CLIENT_ID, client_secret: secret, ...body });
  const newCode = async () => {
    const blob = (await authorize()).headers.location.split('/approve/')[1];
    const res = await decide('admin', blob).expect(200);
    return new URL(res.body.redirectTo).searchParams.get('code')!;
  };
  const exchange = (code: string, over: Record<string, string> = {}) =>
    token({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
      resource: RESOURCE,
      ...over,
    });
  const connect = async () => (await exchange(await newCode()).expect(200)).body;
  const rpc = (access: string, method: string, params?: object) =>
    http()
      .post('/api/v1/chatgpt/mcp')
      .set('Authorization', `Bearer ${access}`)
      .send({ jsonrpc: '2.0', id: 1, method, params });

  beforeAll(async () => {
    process.env.CHATGPT_CONNECTOR_PUBLIC_ORIGIN = ORIGIN;
    process.env.CHATGPT_CONNECTOR_CLIENT_ID = CLIENT_ID;
    process.env.CHATGPT_CONNECTOR_CLIENT_SECRET_SHA256 = createHash('sha256')
      .update(SECRET)
      .digest('hex');
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: () =>
          Promise.resolve({
            totalHits: 1,
            timeToExpire: 60,
            isBlocked: false,
            timeToBlockExpire: 0,
          }),
      })
      .compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    prisma = app.get(PrismaService);
    const run = randomUUID().slice(0, 8);
    for (const [who, role] of [
      ['admin', Role.PLATFORM_ADMIN],
      ['viewer', Role.PLATFORM_VIEWER],
      ['cofounder', Role.CO_FOUNDER],
    ] as const) {
      const u = await prisma.user.create({
        data: {
          email: `gpt-${run}-${who}@example.test`,
          emailVerifiedAt: new Date(),
          status: UserStatus.ACTIVE,
          roles: { create: { role, salonId: null } },
        },
      });
      if (who === 'admin') adminId = u.id;
      jwt[who] = app
        .get(TokenService)
        .signAccessToken(u.id, [role], SessionAudience.ADMIN);
    }
  });

  afterAll(async () => {
    delete process.env.CHATGPT_CONNECTOR_CLIENT_ID;
    await app?.close();
  });

  it('refuses unknown clients and any address that is not ChatGPT', async () => {
    await authorize({ client_id: 'other' }).expect(401);
    for (const bad of [
      'https://evil.example/connector/oauth/x',
      'https://chatgpt.com.evil.example/connector/oauth/x',
      'https://chatgpt.com/connector/oauth/../../x',
      'https://chatgpt.com/connector/oauth/x?y=1',
    ]) {
      const res = await authorize({ redirect_uri: bad }).expect(400);
      expect(res.headers.location).toBeUndefined();
    }
  });

  it('sends protocol errors back to ChatGPT with state and issuer', async () => {
    for (const [over, error] of [
      [{ code_challenge_method: 'plain' }, 'invalid_request'],
      [{ scope: 'admin.write' }, 'invalid_scope'],
      [{ resource: 'https://other.example' }, 'invalid_target'],
    ] as const) {
      const url = new URL((await authorize(over).expect(302)).headers.location);
      expect(url.origin).toBe('https://chatgpt.com');
      expect(url.searchParams.get('error')).toBe(error);
      expect(url.searchParams.get('state')).toBe('s&1');
      expect(url.searchParams.get('iss')).toBe(ORIGIN);
    }
  });

  it('only a platform admin can approve, and a changed request is refused', async () => {
    const blob = (await authorize()).headers.location.split('/approve/')[1];
    await decide('viewer', blob).expect(403);
    await decide('cofounder', blob).expect(403);
    const forged = Buffer.from(
      JSON.stringify({ redirectUri: 'https://evil.example', codeChallenge: challenge }),
    ).toString('base64url');
    await decide('admin', forged).expect(400);
    const no = new URL((await decide('admin', blob, false).expect(200)).body.redirectTo);
    expect(no.searchParams.get('error')).toBe('access_denied');
    expect(no.searchParams.get('code')).toBeNull();
  });

  it('exchanges a code only with the right secret, verifier and address', async () => {
    const code = await newCode();
    await exchange(code, { client_secret: 'wrong' }).expect(401);
    await exchange(code, { code_verifier: 'x'.repeat(43) }).expect(400);
    await exchange(code, {
      redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect',
    }).expect(400);
    const ok = await exchange(code).expect(200);
    expect(ok.headers['cache-control']).toBe('no-store');
    await rpc(ok.body.access_token, 'ping').expect(200);
    // Using the code again ends the connection it made.
    expect((await exchange(code).expect(400)).body.error).toBe('invalid_grant');
    await rpc(ok.body.access_token, 'ping').expect(401);
  });

  it('accepts HTTP Basic client authentication and refreshes', async () => {
    const t = await connect();
    const res = await http()
      .post('/api/v1/chatgpt/token')
      .auth(CLIENT_ID, SECRET)
      .type('form')
      .send({ grant_type: 'refresh_token', refresh_token: t.refresh_token })
      .expect(200);
    await rpc(res.body.access_token, 'ping').expect(200);
    await token({ grant_type: 'refresh_token', refresh_token: t.refresh_token }, 'no').expect(401);
  });

  it('challenges missing, forged and FastQue session tokens', async () => {
    const { access_token } = await connect();
    const missing = await http().post('/api/v1/chatgpt/mcp').send({}).expect(401);
    expect(missing.headers['www-authenticate']).toContain(
      `resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`,
    );
    const [p, id, exp, sig] = access_token.split('.');
    await rpc([p, id, String(Number(exp) + 9999), sig].join('.'), 'ping').expect(401);
    await rpc(jwt.admin, 'ping').expect(401);
    // And the connector's token opens nothing else.
    await http()
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${access_token}`)
      .expect(401);
  });

  it('runs every tool read-only, audited, and without personal data', async () => {
    const { access_token } = await connect();
    const { tools } = (await rpc(access_token, 'tools/list').expect(200)).body.result;
    expect(tools).toHaveLength(11);
    const all: Record<string, string> = {
      from: '2026-12-01',
      to: '2026-12-28',
      metrics: 'appointmentsBooked',
      q: 'a',
    };
    for (const tool of tools) {
      expect(tool.annotations.readOnlyHint).toBe(true);
      const args = Object.fromEntries((tool.inputSchema.required ?? []).map((k: string) => [k, all[k]]));
      const { result } = (await rpc(access_token, 'tools/call', { name: tool.name, arguments: args })).body;
      expect([tool.name, result.isError, result.content[0].text]).toEqual([
        tool.name,
        undefined,
        JSON.stringify(result.structuredContent),
      ]);
      expect(result.content[0].text).not.toMatch(/"[^"]*(phone|email)[^"]*":|@/i);
    }
    expect(
      await prisma.auditLog.count({
        where: { actorUserId: adminId, action: 'CHATGPT_CONNECTOR_READ' },
      }),
    ).toBe(11);
    const bad = await rpc(access_token, 'tools/call', {
      name: 'get_business_overview',
      arguments: { from: 'x', to: '2026-12-28' },
    });
    expect(bad.body.result.isError).toBe(true);
    const proto = await rpc(access_token, 'tools/call', { name: 'constructor' });
    expect(proto.body.error.code).toBe(-32602);
  });

  it('stops at once on disconnect, and when the admin loses the role', async () => {
    const first = await connect();
    const id = first.access_token.split('.')[1];
    const list = await http()
      .get('/api/v1/admin/chatgpt')
      .set('Authorization', `Bearer ${jwt.admin}`)
      .expect(200);
    expect(list.body.connections.map((c: { id: string }) => c.id)).toContain(id);
    await http()
      .delete(`/api/v1/admin/chatgpt/connections/${id}`)
      .set('Authorization', `Bearer ${jwt.admin}`)
      .expect(204);
    await rpc(first.access_token, 'ping').expect(401);
    await token({ grant_type: 'refresh_token', refresh_token: first.refresh_token }).expect(400);

    const second = await connect();
    await prisma.userRole.deleteMany({ where: { userId: adminId } });
    await rpc(second.access_token, 'ping').expect(401);
    await token({ grant_type: 'refresh_token', refresh_token: second.refresh_token }).expect(400);
  });

  it('is off without its settings', async () => {
    delete process.env.CHATGPT_CONNECTOR_CLIENT_ID;
    await http().get('/api/v1/chatgpt/metadata/authorization-server').expect(404);
    await http().post('/api/v1/chatgpt/mcp').send({}).expect(404);
    await authorize().expect(404);
    process.env.CHATGPT_CONNECTOR_CLIENT_ID = CLIENT_ID;
  });
});
