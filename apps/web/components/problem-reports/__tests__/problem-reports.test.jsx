import TestRenderer, { act } from "react-test-renderer";
import { Role } from "@barbercue/shared";
import { canOpenAdminPath } from "../../../lib/admin-route-access";
import { adminNavFor } from "../../admin/shell/admin-nav";

jest.mock("../../../lib/auth-context", () => ({ useAuth: jest.fn() }));
jest.mock("../../../lib/api", () => {
  class ApiError extends Error {}
  return { ApiError, apiFetch: jest.fn(), apiFetchBlob: jest.fn() };
});
jest.mock("next/link", () => ({ __esModule: true, default: ({ href, children, ...p }) => <a href={href} {...p}>{children}</a> }));

const { useAuth } = jest.requireMock("../../../lib/auth-context");
const { apiFetch } = jest.requireMock("../../../lib/api");
const { ReportProblem } = require("../ReportProblem");

const textOf = (node) => (typeof node === "string" ? node : (node.children ?? []).map(textOf).join(""));

describe("Problem reports access", () => {
  it("only platform admins and co-founders open the admin inbox", () => {
    const path = "/dashboard/admin/problem-reports";
    expect(canOpenAdminPath([Role.PLATFORM_ADMIN], path)).toBe(true);
    expect(canOpenAdminPath([Role.CO_FOUNDER], path)).toBe(true);
    expect(canOpenAdminPath([Role.PLATFORM_VIEWER], path)).toBe(false);
    expect(canOpenAdminPath([Role.HR_ADMIN], path)).toBe(false);
    expect(adminNavFor([Role.CO_FOUNDER]).some((i) => i.id === "problem-reports")).toBe(true);
  });
});

describe("ReportProblem", () => {
  beforeEach(() => {
    apiFetch.mockReset();
    globalThis.URL.createObjectURL = jest.fn(() => "blob:x");
    globalThis.URL.revokeObjectURL = jest.fn();
  });

  it("asks a signed-out visitor to sign in", () => {
    useAuth.mockReturnValue({ status: "unauthenticated", user: null });
    let tree;
    act(() => { tree = TestRenderer.create(<ReportProblem />); });
    expect(tree.root.findByType("a").props.href).toBe("/login?next=%2Freport-problem");
  });

  it("sends the description as a multipart report and shows the report number", async () => {
    useAuth.mockReturnValue({ status: "authenticated", user: { id: "u1" } });
    apiFetch.mockImplementation((path, opts) => {
      if (opts?.method === "POST") return Promise.resolve({ id: "r1", number: 42, status: "NEW", description: "x", images: [], messages: [] });
      return Promise.resolve([]);
    });
    let tree;
    await act(async () => { tree = TestRenderer.create(<ReportProblem />); });
    const textarea = tree.root.findByProps({ id: "problem-text" });
    await act(async () => { textarea.props.onChange({ target: { value: "The confirm button does nothing" } }); });
    const send = tree.root.findAllByType("button").find((b) => textOf(b) === "Send report");
    expect(send.props.disabled).toBe(false);
    await act(async () => { await send.props.onClick(); });
    const post = apiFetch.mock.calls.find(([, o]) => o?.method === "POST");
    expect(post[0]).toBe("problem-reports");
    expect(post[1].body.get("description")).toBe("The confirm button does nothing");
    expect(post[1].body.get("platform")).toBe("web");
    expect(textOf(tree.root.findByProps({ role: "status" }))).toContain("Report #42");
  });

  it("keeps the send button disabled for a too-short description", async () => {
    useAuth.mockReturnValue({ status: "authenticated", user: { id: "u1" } });
    apiFetch.mockResolvedValue([]);
    let tree;
    await act(async () => { tree = TestRenderer.create(<ReportProblem />); });
    await act(async () => { tree.root.findByProps({ id: "problem-text" }).props.onChange({ target: { value: "short" } }); });
    expect(tree.root.findAllByType("button").find((b) => textOf(b) === "Send report").props.disabled).toBe(true);
  });
});
