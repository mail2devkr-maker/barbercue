// Style Gallery: every look has a picture in /public/style-gallery and a unique id.
import fs from "fs";
import path from "path";
import { STYLE_CATALOG, catalogImagePath, catalogNames } from "../style-catalog";

describe("Style Gallery catalog", () => {
  it("has 49 unique looks, each with its picture", () => {
    expect(STYLE_CATALOG).toHaveLength(49);
    expect(new Set(STYLE_CATALOG.map((s) => s.id)).size).toBe(49);
    for (const s of STYLE_CATALOG) {
      const file = path.join(__dirname, "../../public", catalogImagePath(s.id));
      expect(fs.existsSync(file)).toBe(true);
    }
  });

  it("splits hair and beard looks for the Google look maker", () => {
    expect(catalogNames("hair")).toHaveLength(29);
    expect(catalogNames("beard")).toHaveLength(20);
    expect(catalogNames("hair")).toContain("Textured Quiff");
    expect(catalogNames("beard")).toContain("Light Stubble");
  });
});
