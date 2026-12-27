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
  it('may not put a price beside the wrong service', () => {
    const list =
      '[{"id":"1","name":"Beard Trim","price":100},{"id":"2","name":"Haircut","price":250}]';
    const at = (t: string, extra = '') => why(t, list + extra);
    expect(at('Our cheapest is a Beard Trim for ₹250.')).toBe('wrong_price');
    expect(at('Haircut ₹100 aur Beard Trim ₹250.')).toBe('wrong_price');
    expect(at('Haircut for ₹250 or a Beard Trim for ₹100.')).toBeNull();
    expect(at('₹250 mein Haircut ya ₹100 mein Beard Trim.')).toBeNull();
    expect(at('Haircut aur Beard Trim ₹350.', '{"total":350}')).toBeNull();
  });
  it('may not invent what a record does not say', () => {
    expect(why('Our team is very gentle with children.')).toBe('staff_claim');
    expect(why('Prices are the same every day of the week.')).toBe(
      'unverified_facility',
    );
    for (const claim of [
      'FastQue is completely free to use.',
      "FastQue's charges are handled by the salon's policies.",
    ])
      expect(why(claim)).toBe('unverified_fastque_fee');
    expect(why('I do not know if FastQue charges any fees.')).toBeNull();
    expect(why('We do not have parking.')).toBe('unverified_facility');
    expect(why('No problem, we have parking.')).toBe('unverified_facility');
    expect(
      why('हाँ, पार्किंग है।', '[{"question":"Is there parking?"}]'),
    ).toBeNull();
    expect(
      why(
        'यहाँ वाई-फाई नहीं है।',
        '[{"question":"ac and wifi","answer":"no"}]',
      ),
    ).toBeNull();
    expect(why('क्ष마 कीजिए।')).toBe('other_script');
  });
  it('may give common grooming advice with a usual interval', () => {
    expect(
      why('For short hair, a cut every 3 to 4 weeks is usual.'),
    ).toBeNull();
    expect(why('Your slot is in 4 weeks.')).toBe('unverified_number:4');
  });
  it('tells "we offer a service" from "we have an offer"', () => {
    expect(why('We offer a Hair Spa.', '[{"name":"Hair Spa"}]')).toBeNull();
    expect(why('We have a big offer today.')).toBe('unverified_offer');
  });
});
