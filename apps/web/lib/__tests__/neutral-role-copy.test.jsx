/**
 * Owner rule (9 Dec 2026): user-visible text never names internal top-level review roles.
 * Scans web, mobile and backend source lines that carry string / JSX text (comments are skipped,
 * and the `superAdmin` variable name is allowed).
 */
const fs = require("fs");
const path = require("path");

const WEB = path.join(__dirname, "..", "..");
const ROOTS = [
  path.join(WEB, "app"),
  path.join(WEB, "components"),
  path.join(WEB, "lib"),
  path.join(WEB, "..", "mobile"),
  path.join(WEB, "..", "backend", "src"),
];
const SKIP = /node_modules|__tests__|\.test\.|\.spec\.|[\/]\.next[\/]|[\/]dist[\/]|[\/]\.expo[\/]/;

function files(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (SKIP.test(p)) continue;
    if (e.isDirectory()) files(p, out);
    else if (/\.(tsx?|jsx?)$/.test(e.name)) out.push(p);
  }
  return out;
}

test("user-visible text uses neutral review-team wording", () => {
  const offenders = [];
  for (const f of ROOTS.flatMap((r) => files(r))) {
    fs.readFileSync(f, "utf8").split(/\r?\n/).forEach((line, i) => {
      const t = line.trim();
      if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) return;
      const text = line.replace(/\bsuperAdmin\b/g, "");
      if (/super[\s-]?admin/i.test(text) && /["'`>]/.test(text)) {
        offenders.push(`${path.relative(path.join(WEB, ".."), f)}:${i + 1}`);
      }
    });
  }
  expect(offenders).toEqual([]);
});
