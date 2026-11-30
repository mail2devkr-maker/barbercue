// Generic JSON-LD injector. `data` is any schema.org-shaped plain object. Some of it is owner-written
// text (salon name, description, address), so the JSON must be made safe to sit inside <script>:
// JSON.stringify alone leaves "</script>" intact, which would let that text close the tag and run
// its own HTML. Escaping <, >, & and the U+2028/U+2029 line separators keeps the JSON identical to
// a JSON parser (search engines read the same data) while it can never break out of the tag.
export function jsonLdSafe(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .split(String.fromCharCode(0x2028)).join("\\u2028")
    .split(String.fromCharCode(0x2029)).join("\\u2029");
}

export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdSafe(data) }} />;
}
