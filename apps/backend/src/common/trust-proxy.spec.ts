import express from 'express';
import request from 'supertest';
import { trustProxyHops } from './trust-proxy';

describe('trustProxyHops (H2)', () => {
  it('defaults to 2 and accepts a sane override', () => {
    expect(trustProxyHops({})).toBe(2);
    expect(trustProxyHops({ TRUST_PROXY_HOPS: '1' })).toBe(1);
    expect(trustProxyHops({ TRUST_PROXY_HOPS: 'abc' })).toBe(2);
    expect(trustProxyHops({ TRUST_PROXY_HOPS: '99' })).toBe(2);
  });

  describe('req.ip with the measured Railway shape', () => {
    const app = express();
    app.set('trust proxy', trustProxyHops({}));
    app.get('/ip', (req, res) => res.json({ ip: req.ip }));

    it('is the real client for "<client>, <edge>"', async () => {
      const r = await request(app).get('/ip').set('X-Forwarded-For', '106.222.249.151, 152.233.68.97');
      expect(r.body.ip).toBe('106.222.249.151');
    });

    it('still picks the client if an edge ever appended to a spoofed header', async () => {
      const r = await request(app).get('/ip').set('X-Forwarded-For', '1.2.3.4, 106.222.249.151, 152.233.68.97');
      expect(r.body.ip).toBe('106.222.249.151');
    });
  });
});
