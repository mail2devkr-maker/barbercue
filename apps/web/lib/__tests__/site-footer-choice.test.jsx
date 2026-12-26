// Homepage keeps the full footer, other pages get the short one, app shells get none.
import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { usePathname } from "next/navigation";
import { HideOnOwnerShell } from "../../components/layout/HideOnOwnerShell";

jest.mock("next/navigation", () => ({ usePathname: jest.fn() }));

const shown = (path) => {
  usePathname.mockReturnValue(path);
  let view;
  act(() => { view = TestRenderer.create(<HideOnOwnerShell compact="short">full</HideOnOwnerShell>); });
  return view.toJSON();
};

it("picks the footer by page", () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  expect(shown("/")).toBe("full");
  expect(shown("/faq")).toBe("short");
  expect(shown("/work")).toBe("short");
  expect(shown("/account/bookings")).toBeNull();
  expect(shown("/dashboard/salons/s1")).toBeNull();
  expect(shown("/employee")).toBeNull();
  expect(shown("/employee/onboarding/new")).toBeNull();
  expect(shown("/employee/login")).toBe("short");
  expect(shown("/employees")).toBe("short");
});
