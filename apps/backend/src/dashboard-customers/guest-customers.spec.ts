import { CustomerDirectoryQueryService } from './customer-directory-query.service';

const d = (s: string) => new Date(s);

function make(rows: unknown[]) {
  const findMany = jest.fn().mockResolvedValue(rows);
  const assertOwnerOrAdminAccess = jest.fn().mockResolvedValue(undefined);
  const svc = new CustomerDirectoryQueryService(
    { queueEntry: { findMany } } as never,
    { assertOwnerOrAdminAccess } as never,
  );
  return { svc, findMany, assertOwnerOrAdminAccess };
}

describe('CustomerDirectoryQueryService.guests', () => {
  it('groups account-less queue visits by phone and categorises by completed visits', async () => {
    const { svc, findMany, assertOwnerOrAdminAccess } = make([
      // newest first, as the query orders them
      { id: 'q1', contactPhone: '+919000000001', contactName: 'Ravi', status: 'COMPLETED', joinedAt: d('2026-12-20T10:00:00Z'), createdByUserId: null, serviceCompletedAt: d('2026-12-20T11:00:00Z'), queueFeedback: { rating: 4, comment: null } },
      { contactPhone: '+919000000001', contactName: 'Ravi K', status: 'COMPLETED', joinedAt: d('2026-12-10T10:00:00Z'), createdByUserId: null },
      { contactPhone: '+919000000001', contactName: null, status: 'CANCELLED', joinedAt: d('2026-12-01T10:00:00Z'), createdByUserId: null },
      { contactPhone: '+919000000002', contactName: 'Asha', status: 'COMPLETED', joinedAt: d('2026-12-19T10:00:00Z'), createdByUserId: 'staff1' },
      { contactPhone: '+919000000003', contactName: 'Zed', status: 'NO_SHOW', joinedAt: d('2026-12-18T10:00:00Z'), createdByUserId: null },
    ]);
    const out = await svc.guests('owner1', 's1');
    expect(assertOwnerOrAdminAccess).toHaveBeenCalledWith('owner1', 's1');
    // only account-less, booking-less entries are read
    expect(findMany.mock.calls[0][0].where).toMatchObject({ salonId: 's1', customerId: null, bookingId: null });
    const byPhone = Object.fromEntries(out.items.map((g) => [g.phone, g]));
    expect(byPhone['+919000000001']).toMatchObject({ name: 'Ravi', totalVisits: 3, completedVisits: 2, segment: 'repeat', joinedVia: 'QR_GUEST', firstVisitAt: '2026-12-01T10:00:00.000Z', lastVisitAt: '2026-12-20T10:00:00.000Z' });
    expect(byPhone['+919000000002']).toMatchObject({ completedVisits: 1, segment: 'new', joinedVia: 'ADDED_BY_SHOP' });
    expect(byPhone['+919000000003']).toMatchObject({ completedVisits: 0, segment: null });
    // the latest completed visit's feedback; nothing to rate when no visit was completed
    expect(byPhone['+919000000001'].feedback).toEqual({ rating: 4, comment: null, link: null });
    expect(byPhone['+919000000002'].feedback).toMatchObject({ rating: null });
    expect(byPhone['+919000000003'].feedback).toBeUndefined();
    expect(out.truncated).toBe(false);
  });
});
