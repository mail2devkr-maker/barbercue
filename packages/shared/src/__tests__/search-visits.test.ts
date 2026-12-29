import { salonInfoSlug, searchEngineOf } from "../index";

describe("searchEngineOf", () => {
  const page = "https://fastque.com/salon-info/x";
  it("knows Google in every country, its app and its ads", () => {
    for (const from of ["https://www.google.com/", "https://www.google.co.in/search?q=salon", "https://google.de/", "https://m.google.com.au/", "android-app://com.google.android.googlequicksearchbox/"])
      expect(searchEngineOf(from, page)).toBe("GOOGLE");
    expect(searchEngineOf("https://www.google.com/", `${page}?gclid=abc`)).toBe("GOOGLE_ADS");
  });
  it("knows the others, and nothing that only looks like a search engine", () => {
    expect(searchEngineOf("https://www.bing.com/", page)).toBe("BING");
    expect(searchEngineOf("https://duckduckgo.com/", page)).toBe("OTHER");
    for (const from of ["", "https://fastque.com/", "https://google.com.evil.example/", "https://notgoogle.com/", "https://mail.google.com/", "https://www.instagram.com/"]) expect(searchEngineOf(from, page)).toBeNull();
  });
});

describe("salonInfoSlug", () => {
  const id = "44a0170e-fe57-4bc1-b36a-c95d72adf4b5";
  it("makes a short readable address that ends with the salon's id", () => {
    expect(salonInfoSlug({ id, name: "Geet Salon & Spa", city: "Greater Noida" })).toBe("geet-salon-and-spa-greater-noida-44a0170e");
    expect(salonInfoSlug({ id, name: "Looks Noida", city: "Noida" })).toBe("looks-noida-44a0170e");
    expect(salonInfoSlug({ id, name: "\u0938\u0932\u0942\u0928", city: null })).toBe("salon-44a0170e");
    const long = salonInfoSlug({ id, name: "A very long salon name that never seems to end at all", city: "Greater Noida" });
    // Longer parts of an address are not kept in the visit counts.
    expect(long.length).toBeLessThanOrEqual(60);
    expect(long).toBe("a-very-long-salon-name-that-never-greater-noida-44a0170e");
  });
});
