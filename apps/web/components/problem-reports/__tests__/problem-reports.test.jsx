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
    const path = "/dashboard/admin/issue-dropbox";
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
    expect(tree.root.findByType("a").props.href).toBe("/login?next=%2Fissue-dropbox");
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
    const send = tree.root.findAllByType("button").find((b) => textOf(b) === "Drop issue");
    expect(send.props.disabled).toBe(false);
    await act(async () => { await send.props.onClick(); });
    const post = apiFetch.mock.calls.find(([, o]) => o?.method === "POST");
    expect(post[0]).toBe("problem-reports");
    expect(post[1].body.get("description")).toBe("The confirm button does nothing");
    expect(post[1].body.get("platform")).toBe("web");
    expect(textOf(tree.root.findByProps({ role: "status" }))).toContain("Issue #42");
  });

  it("shows the full issue description, not one cut line, when an issue is opened", async () => {
    useAuth.mockReturnValue({ status: "authenticated", user: { id: "u1" } });
    const long = "Line one of a long issue that goes on and on.\nSecond line with more detail.";
    apiFetch.mockResolvedValue([{ id: "r1", number: 8, status: "NEW", description: long, images: [], messages: [] }]);
    let tree;
    await act(async () => { tree = TestRenderer.create(<ReportProblem />); });
    const head = () => tree.root.findAll((n) => n.type === "button" && n.props["aria-expanded"] !== undefined)[0];
    const text = () => head().findAll((n) => n.type === "span" && n.children.includes(long))[0];
    expect(text().props.className).toBe("itemText");
    await act(async () => { head().props.onClick(); });
    expect(text().props.className).toBe("itemTextOpen");
  });

  it("admin inbox shows the full description once in the opened issue (DropBox #10)", async () => {
    const { AdminProblemReports } = require("../AdminProblemReports");
    const long = "First line of a long co-founder issue.\nSecond line that must stay readable.";
    apiFetch.mockResolvedValue({
      items: [{ id: "r1", number: 10, priority: "CO_FOUNDER", status: "NEW", category: null, description: long, images: [], messages: [], reporter: { label: "x", roles: [] }, createdAt: "2026-12-03T00:00:00Z" }],
      nextCursor: null,
    });
    let tree;
    await act(async () => { tree = TestRenderer.create(<AdminProblemReports />); });
    const head = () => tree.root.findAll((n) => n.type === "button" && n.props["aria-expanded"] !== undefined)[0];
    const copies = () => tree.root.findAll((n) => (n.type === "span" || n.type === "p") && n.children.includes(long));
    expect(copies().map((n) => n.props.className)).toEqual(["itemText"]);
    await act(async () => { head().props.onClick(); });
    expect(copies().map((n) => n.props.className)).toEqual(["itemTextOpen"]);
  });

  it("keeps the send button disabled for a too-short description", async () => {
    useAuth.mockReturnValue({ status: "authenticated", user: { id: "u1" } });
    apiFetch.mockResolvedValue([]);
    let tree;
    await act(async () => { tree = TestRenderer.create(<ReportProblem />); });
    await act(async () => { tree.root.findByProps({ id: "problem-text" }).props.onChange({ target: { value: "short" } }); });
    expect(tree.root.findAllByType("button").find((b) => textOf(b) === "Drop issue").props.disabled).toBe(true);
  });
});
