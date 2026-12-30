import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { ConsentBanner } from "../ConsentBanner";
import { readConsent, saveConsent } from "../../../lib/visitor-intel/consent";

const mockOpened = {};
jest.mock("next/link", () => ({ __esModule: true, default: ({ children, href }) => <a href={href}>{children}</a> }));
jest.mock("next/navigation", () => ({ usePathname: () => "/" }));
jest.mock("../../../lib/dashboard-flags", () => ({ visitorIntelEnabled: () => true }));
jest.mock("../../../lib/visitor-intel/tracker", () => ({ isTrackablePath: () => true, visitorId: () => "v1" }));
jest.mock("../../../lib/visitor-intel/consent", () => ({
  openCookiePreferences: jest.fn(),
  readConsent: jest.fn(),
  saveConsent: jest.fn(),
  VI_OPEN_PREFERENCES_EVENT: "open-preferences",
}));

global.IS_REACT_ACT_ENVIRONMENT = true;
const realWindow = global.window;
beforeEach(() => {
  jest.clearAllMocks();
  global.window = {
    setTimeout: (fn) => setTimeout(fn, 0),
    clearTimeout: (id) => clearTimeout(id),
    addEventListener: (name, fn) => { mockOpened[name] = fn; },
    removeEventListener: () => {},
  };
});
afterEach(() => { global.window = realWindow; });

async function mount(consent = null) {
  readConsent.mockReturnValue(consent);
  let r;
  await act(async () => { r = TestRenderer.create(<ConsentBanner />); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
  return r;
}
const button = (r, label) => r.root.findAllByType("button").find((b) => b.props.children === label);
const optional = (r) => r.root.findAllByType("input").filter((i) => !i.props.disabled).map((i) => i.props.checked);

test("saying no looks exactly like saying yes", async () => {
  const r = await mount();
  expect(button(r, "Accept all").props.className).toBe(button(r, "Reject non-essential").props.className);
});

test("no optional choice is ticked for the visitor", async () => {
  const r = await mount();
  await act(async () => button(r, "Customise").props.onClick());
  expect(optional(r)).toEqual([false, false]);
  await act(async () => button(r, "Save choices").props.onClick());
  expect(saveConsent).toHaveBeenCalledWith(false, false, "v1", "PREFERENCES");
});

test("Cookie preferences shows the choice made earlier, and nothing ticked without one", async () => {
  const r = await mount({ analytics: true, marketing: false });
  await act(async () => mockOpened["open-preferences"]());
  expect(optional(r)).toEqual([true, false]);
  const fresh = await mount();
  await act(async () => mockOpened["open-preferences"]());
  expect(optional(fresh)).toEqual([false, false]);
});
