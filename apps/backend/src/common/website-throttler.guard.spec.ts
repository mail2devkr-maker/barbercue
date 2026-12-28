import {
  Controller,
  Get,
  Module,
  Post,
  type INestApplication,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import {
  isWebsiteServerRead,
  WebsiteThrottlerGuard,
} from './website-throttler.guard';

const read = (over: object = {}, remoteAddress = 'fd12:3456::7') => ({
  method: 'GET',
  headers: {},
  socket: { remoteAddress },
  ...over,
});

describe('isWebsiteServerRead', () => {
  it('knows the website server on the private network', () => {
    for (const a of ['fd12:3456::7', '::ffff:10.1.2.3', '100.64.0.9'])
      expect(isWebsiteServerRead(read({}, a))).toBe(true);
  });
  it.each([
    [
      'a visitor through the edge',
      read({ headers: { 'x-forwarded-for': '1.2.3.4, 5.6.7.8' } }),
    ],
    ['a signed-in person', read({ headers: { authorization: 'Bearer x' } })],
    ['a session cookie', read({ headers: { cookie: 'a=b' } })],
    ['a write', read({ method: 'POST' })],
    ['a public address', read({}, '49.36.1.2')],
    ['an address outside the shared range', read({}, '100.128.0.1')],
    ['no address', read({ socket: {} })],
  ])('treats %s as a visitor', (_name, req) => {
    expect(isWebsiteServerRead(req)).toBe(false);
  });
});

@Controller()
class PagesController {
  @Get('page') page() {
    return 'ok';
  }
  @Post('page') write() {
    return 'ok';
  }
}
@Module({
  imports: [
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 3 }]),
  ],
  controllers: [PagesController],
  providers: [{ provide: APP_GUARD, useClass: WebsiteThrottlerGuard }],
})
class PagesModule {}

describe('WebsiteThrottlerGuard', () => {
  let app: INestApplication;
  let from = '';
  beforeEach(async () => {
    app = (
      await Test.createTestingModule({ imports: [PagesModule] }).compile()
    ).createNestApplication();
    app.use((req: { socket: object }, _res: unknown, next: () => void) => {
      Object.defineProperty(req.socket, 'remoteAddress', {
        value: from,
        configurable: true,
      });
      next();
    });
    await app.init();
  });
  afterEach(() => app.close());
  const codes = async (send: () => request.Test) => {
    const out: number[] = [];
    for (let i = 0; i < 5; i++) out.push((await send()).status);
    return out;
  };

  it('keeps building pages when many are opened in one minute', async () => {
    from = 'fd12:3456::7';
    expect(
      await codes(() => request(app.getHttpServer()).get('/page')),
    ).toEqual([200, 200, 200, 200, 200]);
  });
  it('still stops one visitor after the usual limit', async () => {
    from = 'fd12:3456::7';
    expect(
      await codes(() =>
        request(app.getHttpServer())
          .get('/page')
          .set('X-Forwarded-For', '1.2.3.4, 5.6.7.8'),
      ),
    ).toEqual([200, 200, 200, 429, 429]);
  });
  it('gives no extra room for writes', async () => {
    from = 'fd12:3456::7';
    expect(
      await codes(() => request(app.getHttpServer()).post('/page')),
    ).toEqual([201, 201, 201, 429, 429]);
  });
});
