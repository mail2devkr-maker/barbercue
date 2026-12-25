import { placeOf, ratingOf, reviewsText } from '../../time/cards';

const en = (english: string) => english;
const at = (addressLine: string, citySlug = 'greater-noida') => ({ addressLine, citySlug, localitySlug: undefined });

describe('what a salon card says about a salon', () => {
  it('shows the address tidied up, with the city only when it is missing', () => {
    expect(placeOf(at('Shop No. 10, Ground Floor , French Apartments ,  Sector 16B, Greater Noida West'))).toBe('Shop No. 10, Ground Floor, French Apartments, Sector 16B, Greater Noida West');
    expect(placeOf(at('Rajnagar Extension', 'ghaziabad'))).toBe('Rajnagar Extension, Ghaziabad');
    expect(placeOf(at(' , ', 'ghaziabad'))).toBe('Ghaziabad');
  });
  it('never invents a rating or a review', () => {
    expect(ratingOf({ ratingAverage: null, ratingCount: 0 })).toBeNull();
    expect(reviewsText({ ratingCount: 0 }, en as never)).toBe('No reviews yet');
    expect(ratingOf({ ratingAverage: 4.75, ratingCount: 1 })).toBe('4.8');
    expect(reviewsText({ ratingCount: 1 }, en as never)).toBe('1 review');
    expect(reviewsText({ ratingCount: 349 }, en as never)).toBe('349 reviews');
  });
});
