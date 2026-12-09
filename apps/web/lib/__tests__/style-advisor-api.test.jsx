// AI Style Advisor / Gallery split (9 Dec): photo checks done in the browser before any upload.
import { photoProblem } from "../style-advisor-api";

const file = (type, size) => ({ type, size });

describe("style advisor photo check", () => {
  it("accepts JPEG, PNG and WebP up to 5 MB", () => {
    expect(photoProblem(file("image/jpeg", 1000))).toBeNull();
    expect(photoProblem(file("image/png", 5 * 1024 * 1024))).toBeNull();
    expect(photoProblem(file("image/webp", 10))).toBeNull();
  });
  it("refuses other types and big files", () => {
    expect(photoProblem(file("image/gif", 10))).toMatch(/JPEG, PNG or WebP/);
    expect(photoProblem(file("image/jpeg", 5 * 1024 * 1024 + 1))).toMatch(/under 5 MB/);
  });
});
