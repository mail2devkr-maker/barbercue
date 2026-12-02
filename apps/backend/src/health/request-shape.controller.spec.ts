import { NotFoundException } from '@nestjs/common';
import { classifyAddress, RequestShapeController } from './request-shape.controller';

describe('RequestShapeController (temporary H2 diagnostic)', () => {
  const ctrl = new RequestShapeController();
  const req = (headers: Record<string, string>, remote = '10.1.2.3') =>
    ({ headers, socket: { remoteAddress: remote }, ip: remote, app: { get: () => false } }) as never;
  afterEach(() => delete process.env.REQUEST_SHAPE_DIAG);

  it('is off (404) unless REQUEST_SHAPE_DIAG=on', () => {
    expect(() => ctrl.shape(req({}))).toThrow(NotFoundException);
  });

  it('reports hops and never reveals private addresses in full', () => {
    process.env.REQUEST_SHAPE_DIAG = 'on';
    const out = ctrl.shape(req({ 'x-forwarded-for': '203.0.113.9, 10.0.0.5, 100.64.1.2', 'x-real-ip': '203.0.113.9' }));
    expect(out.xffCount).toBe(3);
    expect(out.xff).toEqual(['public:203.0.113.9', 'private-v4', 'cgnat-v4']);
    expect(out.socket).toBe('private-v4');
    expect(JSON.stringify(out)).not.toContain('10.0.0.5');
    expect(JSON.stringify(out)).not.toContain('10.1.2.3');
  });

  it('classifies addresses', () => {
    expect(classifyAddress('::ffff:127.0.0.1')).toBe('loopback');
    expect(classifyAddress('fd12::1')).toBe('private-v6');
    expect(classifyAddress('garbage')).toBe('not-an-ip');
    expect(classifyAddress(undefined)).toBe('none');
  });
});
