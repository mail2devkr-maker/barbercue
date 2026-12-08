// AI Style Gallery: the Google AI Mode hand-off is built on the customer's device only.
import { googleAiModeUrl, googleLookPrompt, lookImagePath, salonLookImagePath } from "../style-looks";

describe("Google look hand-off", () => {
  it("asks Google to wait for the photo and to change only the hair or beard, at most 3 looks", () => {
    const p = googleLookPrompt(["Fade", "Crop", "Undercut", "Buzz Cut"], "hair");
    expect(p).toContain("I will send my photo in my next message");
    expect(p).toContain("3 separate realistic images");
    expect(p).toContain("1) Fade, 2) Crop, 3) Undercut");
    expect(p).not.toContain("Buzz Cut");
    expect(p).toContain("change only the hair");
    expect(googleLookPrompt(["Stubble"], "beard")).toContain("change only the beard");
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
