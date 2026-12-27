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
  it('may not add a treatment or contents the salon never listed', () => {
    const list = '[{"name":"Hair Spa","price":700}]';
    expect(
      why('Our Hair Spa has a wonderful head and shoulder massage.', list),
    ).toBe('unverified_treatment');
    expect(why('Our Hair Spa includes a wash.', list)).toBe(
      'unverified_contents',
    );
    expect(
      why('We do not have massage. The closest is Hair Spa.', list),
    ).toBeNull();
    expect(
      why(
        'Our Hair Spa includes a head massage.',
        '[{"name":"Hair Spa","about":"With head massage"}]',
      ),
    ).toBeNull();
  });
  it('tells "we offer a service" from "we have an offer"', () => {
    expect(why('We offer a Hair Spa.', '[{"name":"Hair Spa"}]')).toBeNull();
    expect(why('We have a big offer today.')).toBe('unverified_offer');
  });
});
