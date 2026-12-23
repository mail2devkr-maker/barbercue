import { createHash } from 'node:crypto';
import { QueueFeedbackService } from './queue-feedback.service';
import { queueVisitFeedback } from './feedback-link';

const TOKEN = 'a'.repeat(43);
const HASH = createHash('sha256').update(TOKEN).digest('hex');

function make(entry: unknown, createImpl?: (a: { data: Record<string, unknown> }) => unknown) {
  const findFirst = jest.fn().mockResolvedValue(entry);
  const defaultImpl = async (a: { data: Record<string, unknown> }) => ({
    id: 'f1', createdAt: new Date('2026-12-21T00:00:00Z'), comment: null, ...a.data,
  });
  const create = jest.fn().mockImplementation(createImpl ?? defaultImpl);
  const prisma = { queueEntry: { findFirst }, queueFeedback: { create, findUnique: jest.fn() } };
  return { svc: new QueueFeedbackService(prisma as never), findFirst, create };
}

describe('QueueFeedbackService', () => {
  it('a guest holding the token can rate a COMPLETED entry (lookup is by token hash, not account)', async () => {
    const { svc, findFirst, create } = make({ id: 'q1', salonId: 's1', customerId: null, status: 'COMPLETED' });
    const out = await svc.submit('q1', { guestToken: TOKEN }, { rating: 5, comment: 'Great' });
    expect(findFirst.mock.calls[0][0].where.guestAccessHash).toBe(HASH);
    expect(create.mock.calls[0][0].data).toMatchObject({ queueEntryId: 'q1', salonId: 's1', customerId: null, rating: 5 });
    expect(out.rating).toBe(5);
  });

  it('refuses feedback before the service is completed', async () => {
    const { svc, create } = make({ id: 'q1', salonId: 's1', customerId: null, status: 'IN_SERVICE' });
    await expect(svc.submit('q1', { guestToken: TOKEN }, { rating: 4 })).rejects.toMatchObject({ code: 'QUEUE_FEEDBACK_NOT_COMPLETED' });
    expect(create).not.toHaveBeenCalled();
  });

  it('a malformed or unknown token is a plain not-found, never a lookup', async () => {
    const { svc, findFirst } = make(null);
    await expect(svc.submit('q1', { guestToken: 'short' }, { rating: 4 })).rejects.toMatchObject({ code: 'QUEUE_ENTRY_NOT_FOUND' });
    expect(findFirst).not.toHaveBeenCalled();
    await expect(svc.submit('q1', { guestToken: TOKEN }, { rating: 4 })).rejects.toMatchObject({ code: 'QUEUE_ENTRY_NOT_FOUND' });
  });

  it('a signed-in customer can only rate their own entry', async () => {
    const { svc, findFirst } = make({ id: 'q1', salonId: 's1', customerId: 'u1', status: 'COMPLETED' });
    await svc.submit('q1', { customerId: 'u1' }, { rating: 3 });
    expect(findFirst.mock.calls[0][0].where).toEqual({ id: 'q1', customerId: 'u1' });
  });

  it('a second submit (unique queueEntryId) is a friendly conflict, not a 500', async () => {
    const { svc } = make({ id: 'q1', salonId: 's1', customerId: null, status: 'COMPLETED' }, () => { throw Object.assign(new Error('dup'), { code: 'P2002' }); });
    await expect(svc.submit('q1', { guestToken: TOKEN }, { rating: 5 })).rejects.toMatchObject({ code: 'QUEUE_FEEDBACK_EXISTS' });
  });

  describe('the link a shop sends', () => {
    const secret = process.env.JWT_ACCESS_SECRET;
    beforeEach(() => { process.env.JWT_ACCESS_SECRET = 'test-secret-for-feedback-links'; });
    afterAll(() => { if (secret === undefined) delete process.env.JWT_ACCESS_SECRET; else process.env.JWT_ACCESS_SECRET = secret; });
    const linkFor = (id: string) => queueVisitFeedback({ id, serviceCompletedAt: new Date() }).link!;

    it('opens exactly the visit it was made for', async () => {
      const link = linkFor('q1');
      expect(link).toContain('/feedback/q1#');
      const linkToken = link.split('#')[1];
      const { svc, create } = make({ id: 'q1', salonId: 's1', customerId: null, status: 'COMPLETED' });
      await svc.submit('q1', { linkToken }, { rating: 5 });
      expect(create).toHaveBeenCalledTimes(1);
      const other = make({ id: 'q2', salonId: 's1', customerId: null, status: 'COMPLETED' });
      await expect(other.svc.submit('q2', { linkToken }, { rating: 5 })).rejects.toMatchObject({ code: 'QUEUE_ENTRY_NOT_FOUND' });
      await expect(other.svc.submit('q2', { linkToken: '' }, { rating: 5 })).rejects.toMatchObject({ code: 'QUEUE_ENTRY_NOT_FOUND' });
      expect(other.findFirst).not.toHaveBeenCalled();
    });

    it('is not offered once rated, or after 30 days', () => {
      expect(queueVisitFeedback({ id: 'q1', serviceCompletedAt: new Date(), queueFeedback: { rating: 4, comment: null } })).toEqual({ rating: 4, comment: null, link: null });
      expect(queueVisitFeedback({ id: 'q1', serviceCompletedAt: new Date(Date.now() - 31 * 86_400_000) }).link).toBeNull();
    });
  });
});
