import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { SearchVisitCounter } from "../SearchVisitCounter";

let type = "navigate";
const open = async (referrer, href = "https://fastque.com/salon-info/geet-salon-noida-44a0170e") => {
  const url = new URL(href);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.fetch = jest.fn(async () => ({ ok: true }));
  globalThis.document = { referrer };
  globalThis.window = { location: { href, pathname: url.pathname } };
  jest.spyOn(performance, "getEntriesByType").mockReturnValue([{ type }]);
  let tree;
  await act(async () => { tree = TestRenderer.create(<SearchVisitCounter />); });
  await act(async () => tree.update(<SearchVisitCounter />));
  await act(async () => tree.unmount());
  return fetch.mock.calls;
};
afterEach(() => { type = "navigate"; jest.restoreAllMocks(); delete globalThis.document; delete globalThis.window; delete globalThis.fetch; });

test("a visit from Google is counted once, with the page and nothing about the visitor", async () => {
  const calls = await open("https://www.google.com/", "https://fastque.com/search?phone=98765");
  expect(calls).toHaveLength(1);
  expect(calls[0][0]).toBe("/api/v1/site-metrics/search-visits");
  expect(JSON.parse(calls[0][1].body)).toEqual({ engine: "GOOGLE", path: "/search" });
  expect(calls[0][1].credentials).toBe("omit");
});

test("other visits, reloads and going back are not counted", async () => {
  expect(await open("")).toHaveLength(0);
  expect(await open("https://fastque.com/")).toHaveLength(0);
  type = "reload";
  expect(await open("https://www.google.com/")).toHaveLength(0);
  type = "back_forward";
  expect(await open("https://www.google.com/")).toHaveLength(0);
});
