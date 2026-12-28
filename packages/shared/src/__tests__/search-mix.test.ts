import type { CityDto, SalonListItemDto, SalonListingDto } from "../index";
import { mixByDistance, mixCities, nonPartnerQuery } from "../search-mix";

const p = (id: string, distanceKm: number | null) => ({ id, distanceKm }) as SalonListItemDto;
const o = (id: string, distanceKm: number | null) => ({ id, distanceKm }) as SalonListingDto;
const ids = (...a: Parameters<typeof mixByDistance>) => mixByDistance(...a).map((c) => c.salon.id);

describe("one search list with salons that have not joined", () => {
  it("puts both kinds in one order, nearest first, a partner first at the same distance", () => {
    expect(ids([p("P2", 2), p("P5", 5)], [o("a1", 1), o("a2", 2), o("a9", 9)], true)).toEqual(["a1", "P2", "a2", "P5", "a9"]);
  });
  it("gives partners without a map location every third place", () => {
    expect(ids([p("P1", 1), p("X", null), p("Y", null), p("Z", null)], [o("a2", 2), o("a3", 3), o("a4", 4)], true)).toEqual(["P1", "a2", "X", "a3", "a4", "Y", "Z"]);
  });
  it("opens with a partner when no distance is known", () => {
    expect(ids([p("X", null), p("Y", null)], [o("a", null), o("b", null)], true)).toEqual(["X", "a", "b", "Y"]);
  });
  it("keeps the partners' own order in price and rating sorts", () => {
    expect(ids([p("P9", 9), p("P1", 1)], [o("a", 0)], false)).toEqual(["P9", "P1", "a"]);
  });
  it("asks for the same place, and not at all when a filter needs facts we do not have", () => {
    expect(nonPartnerQuery(new URLSearchParams("city=greater-noida&shopName=looks&sort=distance"))).toBe("city=greater%20noida&q=looks&limit=200");
    expect(nonPartnerQuery(new URLSearchParams("lat=1&lng=2&radiusKm=5"))).toBe("lat=1&lng=2&radiusKm=5&limit=200");
    expect(nonPartnerQuery(new URLSearchParams("city=noida&minRating=4"))).toBeNull();
    expect(nonPartnerQuery(new URLSearchParams("service=haircut"))).toBeNull();
  });
  it("offers each city once, A to Z", () => {
    const c = (id: string, name: string) => ({ id, name }) as CityDto;
    expect(mixCities([c("1", "Noida"), c("2", "Delhi")], [c("2", "Delhi"), c("3", "Gurugram")]).map((x) => x.name)).toEqual(["Delhi", "Gurugram", "Noida"]);
  });
});
