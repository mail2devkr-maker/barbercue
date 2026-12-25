import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { MorningReport } from "../MorningReport";
import { apiFetch } from "../../../lib/api";

jest.mock("next/link", () => ({ __esModule: true, default: ({ children, ...props }) => <a {...props}>{children}</a> }));
let mockLanguage = "EN";
jest.mock("../../../lib/site-language/use-site-language", () => ({ useSiteLanguage: () => ({ language: mockLanguage }) }));
jest.mock("../../../lib/api", () => ({ apiFetch: jest.fn(), ApiError: class extends Error {} }));

const report = {
  salonId: "s1", salonName: "Studio 360", currency: "INR", date: "2026-12-25",
  today: { bookings: 2, firstAt: "2026-12-25T05:00:00.000Z", timezone: "Asia/Kolkata" },
  yesterday: { customers: 5, earnings: 1200 },
  tasks: [{ task: "visit_checks", count: 2 }, { task: "unpaid", count: 3 }, { task: "win_back", count: 6 }, { task: "offer", count: 0 }, { task: "share", count: 0 }],
};
async function mount() {
  let r;
  await act(async () => { r = TestRenderer.create(<MorningReport salonId="s1" />); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
  return r;
}
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  mockLanguage = "EN";
  jest.clearAllMocks();
});

it("shows the numbers and links each task to its page", async () => {
  apiFetch.mockResolvedValueOnce(report);
  const r = await mount();
  expect(apiFetch).toHaveBeenCalledWith("dashboard/salons/s1/morning-report");
  expect(JSON.stringify(r.toJSON())).toContain("2 bookings today, next at 10:30 am. Yesterday: 5 customers, ₹1,200.");
  expect(r.root.findAllByType("a").map((a) => a.props.href)).toEqual(["invoices", "customers", "offers"].map((p) => `/dashboard/salons/s1/${p}`));
});

it("speaks Hinglish without Hindi letters", async () => {
  mockLanguage = "HINGLISH";
  apiFetch.mockResolvedValueOnce(report);
  expect(JSON.stringify((await mount()).toJSON())).not.toMatch(/[ऀ-ॿ]/);
});

it("stays away when the server cannot answer", async () => {
  apiFetch.mockRejectedValueOnce(new Error("offline"));
  expect((await mount()).toJSON()).toBeNull();
});
