import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { SlotWait } from "../SlotWait";
import { apiFetch, ApiError } from "../../../lib/api";

jest.mock("next/link", () => ({ __esModule: true, default: ({ children, ...props }) => <a {...props}>{children}</a> }));
jest.mock("next/navigation", () => ({
  usePathname: () => "/book/studio-360",
  useSearchParams: () => new URLSearchParams("country=in&city=hajipur&staffId=old"),
}));
jest.mock("../../../lib/api", () => ({ apiFetch: jest.fn(), ApiError: class extends Error {} }));

const props = { salonId: "s1", date: "2026-12-26", serviceIds: ["a", "b"], staffId: null, full: false, signedIn: true };
const mine = { id: "w1", date: "2026-12-26", serviceIds: ["b", "a"], staffId: null };
const text = (r) => JSON.stringify(r.toJSON());
async function mount(over = {}) {
  let r;
  await act(async () => { r = TestRenderer.create(<SlotWait {...props} {...over} />); });
  return r;
}
const press = (r) => act(async () => { r.root.findByType("button").props.onClick(); });
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  jest.resetAllMocks();
});

it("puts a customer on the list for the day and takes them off again", async () => {
  apiFetch.mockResolvedValueOnce([]).mockResolvedValueOnce(mine).mockResolvedValueOnce(undefined);
  const r = await mount({ staffId: null });
  expect(text(r)).toContain("No time that suits you?");
  await press(r);
  expect(apiFetch).toHaveBeenLastCalledWith("slot-waits", {
    method: "POST",
    body: JSON.stringify({ salonId: "s1", date: "2026-12-26", serviceIds: ["a", "b"] }),
  });
  expect(text(r)).toContain("You are on the list");
  await press(r);
  expect(apiFetch).toHaveBeenLastCalledWith("slot-waits/w1", { method: "DELETE" });
  expect(text(r)).toContain("Tell me when a time opens");
});

it("shows an existing place only for the same day, services and barber", async () => {
  apiFetch.mockResolvedValue([mine]);
  expect(text(await mount())).toContain("You are on the list");
  expect(text(await mount({ date: "2026-12-27", full: true }))).toContain("This day is full");
  expect(text(await mount({ serviceIds: ["a"] }))).not.toContain("You are on the list");
  expect(text(await mount({ staffId: "x" }))).not.toContain("You are on the list");
});

it("sends a guest to sign in and back to the same day", async () => {
  const r = await mount({ signedIn: false });
  expect(apiFetch).not.toHaveBeenCalled();
  const back = decodeURIComponent(r.root.findByType("a").props.href.split("next=")[1]);
  expect(back).toBe("/book/studio-360?country=in&city=hajipur&serviceId=a%2Cb&date=2026-12-26");
});

it("says why it did not work", async () => {
  apiFetch.mockResolvedValueOnce([]).mockRejectedValueOnce(new ApiError("You can wait for 5 days at a time. Leave one of them first."));
  const r = await mount();
  await press(r);
  expect(text(r)).toContain("You can wait for 5 days at a time.");
  expect(r.root.findByType("button").props.disabled).toBe(false);
});
