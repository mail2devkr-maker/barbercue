import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { ReviewPhotoUpload } from "../ReviewPhotoUpload";
import { apiFetch } from "../../../../lib/api";

jest.mock("../../../../lib/api", () => ({ apiFetch: jest.fn(), ApiError: class extends Error {} }));

const choose = async (r, size = 10) => {
  const input = r.root.findAllByType("input").find((i) => i.props.type === "file");
  const file = new Blob(["x".repeat(size)], { type: "image/jpeg" });
  await act(async () => { await input.props.onChange({ target: { files: [file], value: "x" } }); });
};

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
});

it("sends a menu card as MENU and a shop photo with the chosen kind, then reloads", async () => {
  apiFetch.mockResolvedValue({});
  const onUploaded = jest.fn();
  let menu;
  let shop;
  await act(async () => { menu = TestRenderer.create(<ReviewPhotoUpload applicationId="a1" kind="menu" onUploaded={onUploaded} />); });
  await choose(menu);
  await act(async () => { shop = TestRenderer.create(<ReviewPhotoUpload applicationId="a1" kind="shop" onUploaded={onUploaded} />); });
  await act(async () => { shop.root.findByType("select").props.onChange({ target: { value: "STATIONS" } }); });
  await choose(shop);
  expect(apiFetch.mock.calls.map(([path, o]) => [path, o.body.get("category")])).toEqual([
    ["admin/onboarding-applications/a1/media", "MENU"],
    ["admin/onboarding-applications/a1/media", "STATIONS"],
  ]);
  expect(onUploaded).toHaveBeenCalledTimes(2);
});

it("never sends a photo over 10 MB", async () => {
  let r;
  await act(async () => { r = TestRenderer.create(<ReviewPhotoUpload applicationId="a1" kind="menu" onUploaded={jest.fn()} />); });
  await choose(r, 10 * 1024 * 1024 + 1);
  expect(apiFetch).not.toHaveBeenCalled();
  expect(JSON.stringify(r.toJSON())).toContain("larger than 10 MB");
});
