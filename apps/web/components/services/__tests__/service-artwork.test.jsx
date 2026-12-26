import { SERVICE_CATALOG, toDashboardEntries } from '@barbercue/shared';
import { serviceArtworkId } from '../../../lib/service-artwork';
import { getEditorialAsset } from '../../../lib/editorial/manifest';

const art = (name, category = '', salonType = null) =>
  serviceArtworkId(toDashboardEntries([{ id: '1', name, category, price: 1, durationMinutes: 1 }], salonType)[0]);

// Who is in the pictures. A service for the other audience must never get one.
const SHOWS_A_MAN = /^(barber-flagship|beard-flagship|service-(classic-haircut|taper|buzz-cut|scissor-cut|textured-crop|pompadour|quiff|undercut|head-shave|hot-towel-shave|moustache-grooming|senior-haircut))$/;

it('gives every FastQue preset service a real picture for the right audience, or none', () => {
  const entries = toDashboardEntries(SERVICE_CATALOG.map((s) => ({ id: s.id, name: s.name, category: s.category, price: 1, durationMinutes: 1 })));
  for (const entry of entries) {
    const id = serviceArtworkId(entry);
    if (!id) continue;
    expect(getEditorialAsset(id).source).toBe('ai-generated');
    if (entry.gender === 'MEN') expect([entry.name, id]).toEqual([entry.name, expect.stringMatching(SHOWS_A_MAN)]);
    if (entry.gender === 'WOMEN') expect([entry.name, id]).toEqual([entry.name, expect.not.stringMatching(SHOWS_A_MAN)]);
    expect(entry.gender).not.toBe('KIDS');
  }
});

it.each([
  ['Clean Shave', '', 'service-hot-towel-shave'],
  ['Basic Hairdo', "Women's Hair", 'service-updo'],
  ['Skin Fade', "Men's Hair & Grooming", 'barber-flagship'],
  ['Ladies Highlights', 'Hair Colour', 'process-hair-color'],
  ['Beard + Haircut', '', 'service-classic-haircut'],
  ['Baal Katai', '', 'service-classic-haircut'],
  ['Eyebrows', 'Threading', 'waxing-threading-flagship'],
  ['Upper Lip', 'Waxing & Threading', 'waxing-threading-flagship'],
])('%s (%s) shows %s', (name, category, id) => expect(art(name, category)).toBe(id));

it.each([
  ['Gents Highlights', 'Hair Colour'], ['Gents Gold Facial', 'Facial & Skin'], ['Gents Back Massage', 'Spa / Body Care'],
  ['Kids Haircut', 'Hair'], ['Upper Lip', 'Rica Wax'], ['Full Arms', 'Waxing'], ['Ladies Pedicure', ''], ['Foot Massage', ''],
  ['Saree Draping', ''], ['Groom Makeup', ''], ['Hair + Beard Combo', ''], ['Ladies Head Shave', ''],
])('%s (%s) keeps the icon', (name, category) => expect(art(name, category)).toBeNull());

it('follows the salon type its owner confirmed', () => {
  expect(art('Haircut', '', 'LADIES')).toBe('service-womens-haircut');
  expect(art('Facial', '', 'GENTS')).toBeNull();
});
