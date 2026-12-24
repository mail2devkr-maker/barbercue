import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { Role } from "@barbercue/shared";
import AdminCrmPage from "../page";

let roles;
const mockReplace = jest.fn();
const mockRouter = { replace: mockReplace };

jest.mock("next/navigation", () => ({ useRouter: () => mockRouter }));
jest.mock("next/link", () => ({ __esModule: true, default: ({ children, href }) => <a href={href}>{children}</a> }));
jest.mock("../../../../../../lib/auth-context", () => ({ useAuth: () => ({ user: { roles } }) }));
jest.mock("../../../../../../lib/api", () => ({
  ApiError: class ApiError extends Error {},
  apiFetch: jest.fn(() => new Promise(() => {})),
}));

const listeners = {};
let tree;
function render(hash) {
  globalThis.window = {
    location: { hash },
    addEventListener: (name, fn) => { listeners[name] = fn; },
    removeEventListener: (name) => { delete listeners[name]; },
    setTimeout,
    clearTimeout,
  };
  act(() => { tree = TestRenderer.create(<AdminCrmPage />); });
  return tree;
}

beforeEach(() => {
  roles = [Role.CO_FOUNDER];
  mockReplace.mockClear();
});
afterEach(() => {
  act(() => tree.unmount());
  delete globalThis.window;
});

describe("Field CRM page after the HR tools moved out", () => {
  it("has no offer letter or ID card panel or button, and keeps its other shortcuts", () => {
    const page = render("");
    expect(page.root.findAllByType("form")).toHaveLength(0);
    const hrefs = page.root.findAllByType("a").map((a) => a.props.href);
    expect(hrefs).toEqual(["/dashboard/admin/employees", "/dashboard/admin"]);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it.each([
    ["#offer-letter", "/dashboard/admin/hr/offer-letter"],
    ["#company-id-card", "/dashboard/admin/hr/id-card"],
  ])("sends an old %s link to its new page", (hash, target) => {
    render(hash);
    expect(mockReplace).toHaveBeenCalledWith(target);
  });

  it("also follows an old link opened while already on the page", () => {
    render("");
    globalThis.window.location.hash = "#company-id-card";
    act(() => listeners.hashchange());
    expect(mockReplace).toHaveBeenCalledWith("/dashboard/admin/hr/id-card");
  });

  it("leaves a sales admin on Field CRM, since those tools were never theirs", () => {
    roles = [Role.SALES_ADMIN];
    render("#offer-letter");
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
