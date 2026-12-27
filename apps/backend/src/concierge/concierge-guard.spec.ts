import { checkReply } from './concierge-guard';

const why = (text: string, results = '', used: string[] = []) =>
  checkReply(text, results, used, '').reason;

describe('what the AI may say', () => {
  it('may name who the salon serves only from its record', () => {
    const text = 'Yes, we serve both men and women.';
    expect(why(text, '{"serves":"not known"}')).toBe('unverified_audience');
    expect(why(text, '{"serves":"men and women"}')).toBeNull();
  });
  it('may not promise a facility, but may say it does not know', () => {
    expect(why('Yes, we do home visits.')).toBe('unverified_facility');
    expect(why('हाँ, घर पर सेवा मिलती है।')).toBe('unverified_facility');
    expect(
      why("I don't know if we do home visits. Shall I ask a person?"),
    ).toBeNull();
  });
  it('tells "we offer a service" from "we have an offer"', () => {
    expect(why('We offer a Hair Spa.')).toBeNull();
    expect(why('We have a big offer today.')).toBe('unverified_offer');
  });
});
