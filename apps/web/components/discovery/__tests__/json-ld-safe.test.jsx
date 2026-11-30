import { renderToStaticMarkup } from "react-dom/server";
import { JsonLd, jsonLdSafe } from "../JsonLd";

// Security regression (C1): owner-written salon text is placed in JSON-LD inside a <script> tag.
describe("JsonLd escaping", () => {
  const evil = {
    "@type": "HairSalon",
    name: "Shop & Co",
    description: '</script><script>alert(document.cookie)</script><!-- ' + String.fromCharCode(0x2028) + ' x ' + String.fromCharCode(0x2029) + ' y',
  };

  it("never lets owner text close the script tag or open a new one", () => {
    const html = renderToStaticMarkup(<JsonLd data={evil} />);
    const inner = html.replace(/^<script type="application\/ld\+json">/, "").replace(/<\/script>$/, "");
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(html.match(/<\/script>/g)).toHaveLength(1);
    expect(inner).not.toMatch(new RegExp('[<>&' + String.fromCharCode(0x2028, 0x2029) + ']'));
  });

  it("still parses back to exactly the same data for search engines", () => {
    expect(JSON.parse(jsonLdSafe(evil))).toEqual(evil);
    expect(JSON.parse(jsonLdSafe({ a: [1, "x"], b: null }))).toEqual({ a: [1, "x"], b: null });
  });
});
