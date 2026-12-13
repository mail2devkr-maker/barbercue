import { Role, SessionAudience } from '@barbercue/shared';
import {
  delegatedAccessFor,
  delegatedUserIds,
  hasDelegatedAccess,
} from './delegated-access';

const ID = '11111111-2222-4333-8444-555555555555';
const env = { DELEGATED_CRM_ANALYTICS_USER_IDS: ` ${ID.toUpperCase()} , not-a-uuid,` };
const coFounder = { id: ID, roles: [Role.CO_FOUNDER], audience: SessionAudience.ADMIN };

describe('delegated access', () => {
  it('reads only well-formed ids', () => {
    expect([...delegatedUserIds('crmAnalytics', env)]).toEqual([ID]);
    expect(delegatedUserIds('customerCredits', env).size).toBe(0);
  });

  it('admits a listed co-founder in an admin session only', () => {
    expect(hasDelegatedAccess(coFounder, 'crmAnalytics', env)).toBe(true);
    expect(hasDelegatedAccess(coFounder, 'customerCredits', env)).toBe(false);
    expect(hasDelegatedAccess({ ...coFounder, audience: SessionAudience.STAFF }, 'crmAnalytics', env)).toBe(false);
    expect(hasDelegatedAccess({ ...coFounder, roles: [Role.SALES_ADMIN] }, 'crmAnalytics', env)).toBe(false);
    expect(hasDelegatedAccess({ ...coFounder, id: '99999999-2222-4333-8444-555555555555' }, 'crmAnalytics', env)).toBe(false);
    expect(hasDelegatedAccess(undefined, 'crmAnalytics', env)).toBe(false);
  });

  it('lists the powers a user holds', () => {
    expect(delegatedAccessFor(coFounder, env)).toEqual(['crmAnalytics']);
    expect(delegatedAccessFor(coFounder, {})).toEqual([]);
  });
});
