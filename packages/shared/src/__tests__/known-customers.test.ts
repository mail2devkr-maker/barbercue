import { knownCustomersImportSchema, parseKnownCustomerLines } from '../known-customers';

describe('known customers list', () => {
  it('reads one person per line, with an optional name', () => {
    expect(parseKnownCustomerLines('98765 43210\n\n+91 91234 56789, Asha  Rao\r\nabc;Ravi')).toEqual([
      { phone: '98765 43210' },
      { phone: '+91 91234 56789', name: 'Asha Rao' },
      { phone: 'abc', name: 'Ravi' },
    ]);
  });

  it('always produces entries the server accepts', () => {
    const contacts = parseKnownCustomerLines(`, only a name\n${'9'.repeat(80)},${'n'.repeat(200)}`);
    expect(knownCustomersImportSchema.parse({ contacts })).toEqual({ contacts, save: false });
  });
});
