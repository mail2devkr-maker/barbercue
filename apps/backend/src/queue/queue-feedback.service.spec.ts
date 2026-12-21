import { createHash } from 'node:crypto';
import { QueueFeedbackService } from './queue-feedback.service';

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
});
