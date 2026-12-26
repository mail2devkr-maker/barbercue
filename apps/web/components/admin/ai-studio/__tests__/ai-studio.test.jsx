import TestRenderer, { act } from "react-test-renderer";
import { Role } from "@barbercue/shared";
import { canOpenAdminPath } from "../../../../lib/admin-route-access";
import { adminNavFor } from "../../shell/admin-nav";
import { AdminAiStudio } from "../AdminAiStudio";

jest.mock("../../../../lib/api", () => {
  class ApiError extends Error {}
  return { ApiError, apiFetch: jest.fn() };
});
const { apiFetch, ApiError } = jest.requireMock("../../../../lib/api");
const textOf = (node) => (typeof node === "string" ? node : (node.children ?? []).map(textOf).join(""));
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 5)); });

const dto = (settings = {}, over = {}) => ({
  settings: { rollout: "PILOT", pilotSalonIds: ["s1"], freeMonthlyCredits: 10, maxDailyRendersPerSalon: 20, retentionDays: 180, disabledTemplateIds: ["festival"], ...settings },
  pilotShops: [{ id: "s1", name: "Royal Cuts" }],
  ready: true,
  problems: [],
  templates: [{ id: "festival", name: "Festival" }, { id: "discount", name: "Special offer" }],
  stats: { videosTotal: 9, videosToday: 1, videosThisMonth: 4, activeShopsThisMonth: 2, failedThisMonth: 0, successRate: 100, averageRenderSeconds: 31, storageBytes: 5e6, creditsGranted: 0, waiting: 0, byCity: [], byTemplate: [], recentFailures: [] },
  ...over,
});
let page;
async function open(first = dto()) {
  apiFetch.mockReset().mockResolvedValue(first);
  await act(async () => { page = TestRenderer.create(<AdminAiStudio />); });
  await flush();
}
const sent = (method) => apiFetch.mock.calls.filter(([, o]) => o?.method === method).map(([path, o]) => [path, JSON.parse(o.body)]);
afterEach(() => act(() => page?.unmount()));

describe("Admin AI Marketing Studio", () => {
  it("is in the menu for the roles the server allows, and for nobody else", () => {
    const path = "/dashboard/admin/ai-studio";
    for (const r of Object.values(Role)) {
      const may = r === Role.PLATFORM_ADMIN || r === Role.CO_FOUNDER;
      expect(canOpenAdminPath([r], path)).toBe(may);
      expect(adminNavFor([r]).some((i) => i.id === "ai-studio")).toBe(may);
    }
  });

  it("shows the numbers, and says what is missing on the server", async () => {
    await open(dto({}, { ready: false, problems: ["FFmpeg is not installed"] }));
    const text = textOf(page.root);
    expect(text).toContain("31 sec");
    expect(text).toContain("Royal Cuts");
    expect(text).toContain("FFmpeg is not installed");
  });

  it("saves who can use it, limits and templates", async () => {
    await open();
    const { root } = page;
    await act(async () => root.findAll((n) => n.type === "input" && n.props.type === "radio")[2].props.onChange());
    const boxes = root.findAll((n) => n.type === "input" && n.props.type === "checkbox");
    expect(boxes.map((b) => b.props.checked)).toEqual([false, true]);
    await act(async () => boxes[0].props.onChange());
    act(() => root.findAll((n) => n.type === "input" && n.props.type === "number")[0].props.onChange({ target: { value: "25" } }));
    await act(async () => root.findAllByType("form")[0].props.onSubmit({ preventDefault() {} }));
    expect(sent("PATCH").map((x) => x[1])).toEqual([{ rollout: "ALL" }, { disabledTemplateIds: [] }, { freeMonthlyCredits: 25 }]);
  });

  it("uses the same key when a grant is tried again, and a new one after it worked", async () => {
    await open();
    const picker = () => page.root.findAll((n) => n.props.label === "Shop" && n.props.search)[0];
    const submit = () => act(async () => page.root.findAllByType("form")[1].props.onSubmit({ preventDefault() {} }));
    act(() => picker().props.onChange({ id: "s1", name: "Royal Cuts", publicId: "P1" }));
    apiFetch.mockRejectedValueOnce(new ApiError("No connection"));
    await submit();
    expect(textOf(page.root)).toContain("No connection");
    await submit();
    act(() => picker().props.onChange({ id: "s1", name: "Royal Cuts", publicId: "P1" }));
    await submit();
    const keys = sent("POST").map((x) => x[1].grantKey);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[1]);
  });
});
