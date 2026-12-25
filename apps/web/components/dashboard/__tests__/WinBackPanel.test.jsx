import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { WinBackPanel } from "../WinBackPanel";
import { apiFetch } from "../../../lib/api";

jest.mock("../../ui/Button", () => ({ Button: ({ children, ...props }) => <button {...props}>{children}</button> }));
jest.mock("../../../lib/site-language/use-site-language", () => ({ useSiteLanguage: () => ({ language: "EN" }) }));
jest.mock("../../../lib/api", () => ({ apiFetch: jest.fn(), ApiError: class extends Error {} }));

const collect = (node) => {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collect).join("");
  return collect(node.children);
};
const flush = async () => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); }); };
const shop = { name: "Studio 360", url: "https://fastque.com/in/hajipur/studio-360" };
const lastVisitAt = new Date(Date.now() - 45 * 86_400_000).toISOString();
const asha = { key: "c1", name: "Asha Rao", phone: "+919876543210", lastVisitAt, visits: 2, lastService: "Haircut", inApp: true, invitedAt: null };
const guest = { ...asha, key: "+919123456789", name: null, phone: "+919123456789", inApp: false };
const list = (people) => ({ total: people.length, canNotify: people.filter((p) => p.inApp && !p.invitedAt).length, people });
const posts = () => apiFetch.mock.calls.filter(([, o]) => o?.method === "POST");

async function mount(props = {}) {
  let r;
  await act(async () => { r = TestRenderer.create(<WinBackPanel salonId="s1" shop={shop} {...props} />); });
  await flush();
  return r;
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
});

it("shows nothing when nobody stayed away, or when the server cannot answer", async () => {
  apiFetch.mockResolvedValueOnce(list([]));
  expect((await mount()).toJSON()).toBeNull();
  apiFetch.mockRejectedValueOnce(new Error("offline"));
  expect((await mount()).toJSON()).toBeNull();
});

it("sends the app message with one press and says how many got it", async () => {
  apiFetch.mockResolvedValueOnce(list([asha, guest])).mockResolvedValueOnce({ sent: 1 }).mockResolvedValueOnce(list([{ ...asha, invitedAt: lastVisitAt }, guest]));
  const r = await mount();
  expect(collect(r.toJSON())).toContain("2 customers have not come for a month or more.");
  const send = r.root.findAllByType("button").find((b) => collect(b.props.children) === "Send 1 app message");
  await act(async () => { send.props.onClick(); });
  await flush();
  expect(posts().map(([p]) => p)).toEqual(["dashboard/salons/s1/win-back"]);
  const text = collect(r.toJSON());
  expect(text).toContain("Message sent to 1 customer.");
  expect(text).toContain("Asked this month");
  expect(text).not.toContain("Send 1 app message");
});

it("opens WhatsApp for one person with the shop's own link and remembers it", async () => {
  apiFetch.mockResolvedValueOnce(list([guest])).mockResolvedValue({ invitedAt: lastVisitAt });
  const r = await mount();
  const link = r.root.findByType("a");
  expect(link.props.href).toMatch(/^https:\/\/wa\.me\/919123456789\?text=/);
  expect(decodeURIComponent(link.props.href)).toContain(`Studio 360. Choose a time that suits you:\n${shop.url}`);
  await act(async () => { link.props.onClick(); });
  expect(posts()).toEqual([["dashboard/salons/s1/win-back/invited", { method: "POST", body: JSON.stringify({ key: guest.key }) }]]);
  expect(collect(r.toJSON())).toContain("Asked this month");
});

it("offers no message while customers cannot open the shop's page", async () => {
  apiFetch.mockResolvedValueOnce(list([asha]));
  const r = await mount({ shop: null });
  expect(r.root.findAllByType("a")).toHaveLength(0);
  expect(r.root.findAllByType("button")).toHaveLength(0);
  expect(collect(r.toJSON())).toContain("once your shop page is open");
});
