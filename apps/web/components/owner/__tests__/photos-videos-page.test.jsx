import React, { Suspense, act } from "react";
import TestRenderer from "react-test-renderer";
import { activeItemId, hrefFor, navItemsFor } from "../owner-nav";
import PhotosVideosPage from "../../../app/(dashboard)/dashboard/salons/[salonId]/photos-videos/page";
import DashboardPhotosPage from "../../../app/(dashboard)/dashboard/salons/[salonId]/photos/page";
import { ShopPhotoManager } from "../../dashboard/ShopPhotoManager";
import { ShopVideoManager } from "../../dashboard/ShopVideoManager";
import { SetupNavigation } from "../../dashboard/SetupNavigation";
import { RequireRole } from "../../auth/RequireRole";

jest.mock("../../auth/RequireRole", () => ({ RequireRole: ({ children }) => children }));
jest.mock("../../dashboard/ShopPhotoManager", () => ({ ShopPhotoManager: () => null }));
jest.mock("../../dashboard/ShopVideoManager", () => ({ ShopVideoManager: () => null }));
jest.mock("../../dashboard/SetupNavigation", () => ({ SetupNavigation: () => null }));

async function render(Page) {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const params = Promise.resolve({ salonId: "s1" });
  let r;
  await act(async () => { r = TestRenderer.create(<Suspense fallback={null}><Page params={params} /></Suspense>); });
  await act(async () => {});
  return r;
}

describe("Photos & Videos in the owner menu", () => {
  it("sits in the Shop section directly below Services, for owners only", () => {
    const shop = navItemsFor("owner").filter((i) => i.group === "SHOP");
    const at = shop.findIndex((i) => i.id === "services");
    expect(shop[at + 1]).toMatchObject({ id: "photos-videos", label: "Photos & Videos" });
    expect(navItemsFor("staff").map((i) => i.id)).not.toContain("photos-videos");
  });

  it("opens its own page and is highlighted there, not on the setup Photos step", () => {
    const items = navItemsFor("owner");
    const item = items.find((i) => i.id === "photos-videos");
    expect(hrefFor(item, "s1")).toBe("/dashboard/salons/s1/photos-videos");
    expect(activeItemId("/dashboard/salons/s1/photos-videos", "", "s1", items)).toBe("photos-videos");
    expect(activeItemId("/dashboard/salons/s1/photos", "", "s1", items)).toBeNull();
  });
});

describe("the two photo pages", () => {
  it("share one photo manager; only the new page has videos and only the setup step has the wizard", async () => {
    const page = await render(PhotosVideosPage);
    expect(page.root.findByType(ShopPhotoManager).props.salonId).toBe("s1");
    expect(page.root.findByType(ShopVideoManager).props.salonId).toBe("s1");
    expect(page.root.findAllByType(SetupNavigation)).toHaveLength(0);

    const step = await render(DashboardPhotosPage);
    expect(step.root.findByType(ShopPhotoManager).props.salonId).toBe("s1");
    expect(step.root.findAllByType(ShopVideoManager)).toHaveLength(0);
    expect(step.root.findAllByType(SetupNavigation).map((n) => n.props.section)).toEqual(["steps", "actions"]);
    expect(step.root.findByType(RequireRole).props.roles).toEqual(page.root.findByType(RequireRole).props.roles);
  });
});
