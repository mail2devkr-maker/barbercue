import assert from "node:assert/strict";
import test from "node:test";
import { isAllowedUrl, safeFileName } from "./admin-shell.ts";

test("only the live portal loads inside the app", () => {
  assert.equal(isAllowedUrl("https://fastque.com/dashboard/admin"), true);
  assert.equal(isAllowedUrl("https://www.fastque.com/admin/login"), true);
  assert.equal(isAllowedUrl("blob:https://fastque.com/abc"), true);
  assert.equal(isAllowedUrl("http://fastque.com/dashboard/admin"), false);
  assert.equal(isAllowedUrl("https://fastque.com.evil.example/"), false);
  assert.equal(isAllowedUrl("https://evil.example/?u=https://fastque.com"), false);
  assert.equal(isAllowedUrl("https://api.fastque.com/x"), false);
  assert.equal(isAllowedUrl("tel:+911234567890"), false);
  assert.equal(isAllowedUrl("intent://scan/#Intent;end"), false);
  assert.equal(isAllowedUrl("not a url"), false);
});

test("exported file names are safe", () => {
  assert.equal(safeFileName("fastque-orders.xlsx"), "fastque-orders.xlsx");
  assert.equal(safeFileName("../../etc/passwd"), "-..-etc-passwd");
  assert.equal(safeFileName("a/b\\c:d.csv"), "a-b-c-d.csv");
  assert.equal(safeFileName(""), "fastque-export");
  assert.equal(safeFileName("...hidden"), "hidden");
});
