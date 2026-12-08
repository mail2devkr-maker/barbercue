// AI Style Gallery: the Google AI Mode hand-off is built on the customer's device only.
import { googleAiModeUrl, googleLookPrompt, googleNextLookPrompt, lookImagePath, salonLookImagePath } from "../style-looks";

describe("Google look hand-off", () => {
  it("asks Google to wait for the photo and make ONE image that changes only the hair or beard", () => {
    const p = googleLookPrompt("Textured Quiff", "hair");
    expect(p).toContain("I will send my photo in my next message");
    expect(p).toContain("ONE edited image of MY photo");
    expect(p).toContain("change only my hair to a Textured Quiff hairstyle");
    expect(p).not.toMatch(/separate|3 /);
    expect(googleLookPrompt("Stubble", "beard")).toContain("change only my beard to a Stubble beard style");
  });

  it("asks for the next look in the same Google chat", () => {
    const p = googleNextLookPrompt("Crop", "hair");
    expect(p).toContain("ONE more edited image of my same photo");
    expect(p).toContain("change only my hair to a Crop hairstyle");
  });

  it("opens Google Search in AI Mode with the prompt encoded", () => {
    const url = new URL(googleAiModeUrl('Fade & "crop"'));
    expect(url.origin).toBe("https://www.google.com");
    expect(url.searchParams.get("udm")).toBe("50");
    expect(url.searchParams.get("q")).toBe('Fade & "crop"');
  });

  it("builds the private picture routes", () => {
    expect(lookImagePath("l1")).toBe("style-advisor/looks/l1/image");
    expect(salonLookImagePath("s1", "l1")).toBe("dashboard/salons/s1/style-looks/l1/image");
  });
});
