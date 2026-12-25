import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { KnownCustomersPanel, importSummary } from "../KnownCustomersPanel";
import { apiFetch } from "../../../lib/api";

jest.mock("../../ui/Button", () => ({ Button: ({ children, ...props }) => <button {...props}>{children}</button> }));
jest.mock("../../../lib/site-language/use-site-language", () => ({ useSiteLanguage: () => ({ language: "EN" }) }));
jest.mock("../../../lib/api", () => ({
  apiFetch: jest.fn(),
  ApiError: class extends Error {
    constructor(status) { super("failed"); this.status = status; }
  },
}));

const collect = (node) => {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collect).join("");
  return collect(node.children);
};
const flush = async () => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); }); };
const button = (r, label) => r.root.findAllByType("button").find((b) => label.test(collect(b.props.children)));
const posts = () => apiFetch.mock.calls.filter(([, o]) => o?.method === "POST").map(([, o]) => JSON.parse(o.body));

async function mount(onChanged = jest.fn(), shop = null) {
  let r;
  await act(async () => { r = TestRenderer.create(<KnownCustomersPanel salonId="s1" shop={shop} onChanged={onChanged} />); });
  await flush();
  return r;
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
});

it("checks first, saves only after the owner presses Save, then refreshes the customers", async () => {
  apiFetch.mockImplementation(async (_path, options) => {
    if (options?.method === "POST") {
      const { save } = JSON.parse(options.body);
      return { saved: save, total: 2, added: 1, alreadyOnList: 0, repeatedInList: 0, invalid: [1] };
    }
    return { total: 0, items: [], nextOffset: null };
  });
  const onChanged = jest.fn();
  const r = await mount(onChanged);
  expect(button(r, /^Save/)).toBeUndefined();
  await act(async () => { r.root.findByProps({ id: "known-customers-text" }).props.onChange({ target: { value: "98765 43210, Asha\nabc" } }); });
  await act(async () => { button(r, /^Check$/).props.onClick(); });
  await flush();
  expect(posts()).toEqual([{ contacts: [{ phone: "98765 43210", name: "Asha" }, { phone: "abc" }], save: false }]);
  expect(onChanged).not.toHaveBeenCalled();
  expect(collect(r.toJSON())).toContain("1 number will be added. 1 number not valid, so left out (entry 2).");

  await act(async () => { button(r, /^Save 1 number$/).props.onClick(); });
  await flush();
  expect(posts()[1].save).toBe(true);
  expect(onChanged).toHaveBeenCalledTimes(1);
  expect(collect(r.toJSON())).toContain("1 number saved.");
});

it("shows nothing when the server does not have the list yet", async () => {
  const { ApiError } = jest.requireMock("../../../lib/api");
  apiFetch.mockRejectedValue(new ApiError(404));
  expect((await mount()).toJSON()).toBeNull();
});

it("says what was repeated and already on the list", () => {
  expect(importSummary({ saved: true, total: 4, added: 2, alreadyOnList: 1, repeatedInList: 1, invalid: [] })).toBe(
    "2 numbers saved. 1 number already on your list. 1 number repeated.",
  );
});

it("adds one person with one press, and invites them from the owner's own WhatsApp", async () => {
  const shop = { name: "Studio 360", url: "https://fastque.com/in/hajipur/studio-360" };
  let items = [];
  apiFetch.mockImplementation(async (path, options) => {
    if (path.endsWith("/invited")) return { invitedAt: "2026-12-25T05:00:00.000Z" };
    if (options?.method === "POST") {
      items = [{ id: "k1", phone: "+919876543210", name: "Asha", invitedAt: null }];
      return { saved: true, total: 1, added: 1, alreadyOnList: 0, repeatedInList: 0, invalid: [] };
    }
    return { total: items.length, items, nextOffset: null };
  });
  const r = await mount(jest.fn(), shop);
  await act(async () => { r.root.findByProps({ id: "known-customer-phone" }).props.onChange({ target: { value: "98765 43210" } }); });
  await act(async () => { r.root.findByProps({ id: "known-customer-name" }).props.onChange({ target: { value: " Asha " } }); });
  await act(async () => { r.root.findByType("form").props.onSubmit({ preventDefault() {} }); });
  await flush();
  expect(posts()).toEqual([{ contacts: [{ phone: "98765 43210", name: "Asha" }], save: true }]);
  expect(r.root.findByProps({ id: "known-customer-phone" }).props.value).toBe("");

  const link = r.root.findAllByType("a").find((a) => collect(a.props.children).trim() === "Invite");
  expect(decodeURIComponent(link.props.href)).toBe(`https://wa.me/919876543210?text=Hello Asha! You can now book Studio 360 from your phone and skip the wait:\n${shop.url}`);
  await act(async () => { link.props.onClick(); });
  expect(apiFetch).toHaveBeenCalledWith("dashboard/salons/s1/known-customers/k1/invited", { method: "POST" });
  expect(collect(r.toJSON())).toContain("Invited");
});
