import { isAdult, screenTalentAd, talentFlagsFrom, talentProfileSchema, talentVacancySchema, talentPrivacySchema, TALENT_VACANCY_NEXT } from '../talent';
import { TALENT_COPY } from '../talent-copy';

const codes = (t: string) => screenTalentAd(t).map((f) => f.code);
describe('talent shared rules', () => {
  it('keeps every sub-flag off unless the master flag is on', () => {
    expect(talentFlagsFrom({ TALENT_JOB_SEARCH_ENABLED: 'true' }).jobSearch).toBe(false);
    expect(talentFlagsFrom({ FASTQUE_TALENT_ENABLED: 'true' })).toEqual({ talent: true, jobSearch: false, employerHiring: false, instantHiring: false, aiMatching: false, publicProfiles: false, monetization: false });
    expect(talentFlagsFrom({ FASTQUE_TALENT_ENABLED: '1' }).talent).toBe(false);
  });
  it('accepts adults only', () => {
    const now = new Date('2026-11-24T00:00:00Z');
    expect(isAdult('2008-11-24', now)).toBe(true);
    expect(isAdult('2008-11-25', now)).toBe(false);
    expect(isAdult('garbage', now)).toBe(false);
  });
  it.each([
    ['Pay registration fee before joining', 'ASKS_MONEY'], ['Female only', 'GENDER_RELIGION_CASTE'], ['Only female candidates', 'GENDER_RELIGION_CASTE'], ['केवल महिला', 'GENDER_RELIGION_CASTE'],
    ['Escort work', 'SEXUAL'], ['Freshers below 18 welcome', 'MINOR'], ['Whatsapp your Aadhaar', 'IDENTITY_DOCS'], ['Call 98765 43210', 'CONTACT_IN_TEXT'], ['Age limit 25', 'AGE_LIMIT'],
  ])('flags %s', (t, c) => expect(codes(t)).toContain(c));
  it('leaves an ordinary salon advert alone', () => {
    expect(codes("Experienced women's hairstylist for a unisex salon. Haircut, colour and keratin. Training provided.")).toEqual([]);
  });
  it('rejects contradictory availability and pay', () => {
    expect(talentProfileSchema.shape.availability.safeParse(['NOT_LOOKING', 'DAILY']).success).toBe(false);
    expect(talentVacancySchema.safeParse({ salaryMinPaise: 200, salaryMaxPaise: 100 }).success).toBe(false);
    expect(talentPrivacySchema.safeParse({ visibility: 'EVERYONE' }).success).toBe(false);
  });
  it('never lets a rejected vacancy go live without review', () => expect(TALENT_VACANCY_NEXT.REJECTED).toEqual(['PENDING_REVIEW']));
  it('has the same copy keys in English and Hindi', () => {
    expect(Object.keys(TALENT_COPY.hi).sort()).toEqual(Object.keys(TALENT_COPY.en).sort());
    expect(Object.values(TALENT_COPY.hi).every((v) => v.trim())).toBe(true);
  });
});
