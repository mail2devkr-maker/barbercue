import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { SALON_VIDEO_UPLOAD } from "@barbercue/shared";
import { ShopVideoManager } from "../ShopVideoManager";
import { ApiError, apiFetch } from "../../../lib/api";

jest.mock("../../../lib/api", () => ({ apiFetch: jest.fn(), ApiError: class ApiError extends Error {} }));

const MB = 1024 * 1024;
const video = (id, sizeBytes = 0.5 * MB) => ({ id, url: `https://files.test/${id}.mp4`, mimeType: "video/mp4", sizeBytes, createdAt: "2026-12-23T00:00:00.000Z" });
const textOf = (node) => (node == null ? "" : typeof node === "string" ? node : Array.isArray(node) ? node.map(textOf).join("") : textOf(node.children));
const text = (r) => textOf(r.toJSON());
const button = (r, label) => r.root.findAll((n) => n.type === "button" && textOf(n.props["aria-label"] ?? n.props.children) === label)[0];
const fileOf = (name, size) => {
  const file = new File(["x"], name, { type: "video/mp4" });
  Object.defineProperty(file, "size", { value: size });
  return file;
};

async function mount(existing) {
  apiFetch.mockResolvedValueOnce(existing);
  let r;
  await act(async () => { r = TestRenderer.create(<ShopVideoManager salonId="s1" />); });
  return r;
}
const pick = (r, file) => act(async () => { r.root.findByType("input").props.onChange({ target: { files: [file], value: "x" } }); });

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  apiFetch.mockReset();
  URL.createObjectURL = jest.fn(() => "blob:preview");
  URL.revokeObjectURL = jest.fn();
  globalThis.window = { ...(globalThis.window ?? {}), confirm: jest.fn(() => true) };
});

describe("ShopVideoManager", () => {
  it("states the owner's limits: three videos, 3 MB in total", async () => {
    expect(SALON_VIDEO_UPLOAD).toMatchObject({ maxPerSalon: 3, maxTotalBytes: 3 * MB });
    const r = await mount([]);
    expect(text(r)).toContain("up to 3 short videos, 3 MB in total");
    expect(text(r)).toContain("0 of 3 videos added");
  });

  it("previews a chosen video, then uploads it", async () => {
    const r = await mount([]);
    await pick(r, fileOf("tour.mp4", MB));
    expect(r.root.findByType("video").props.src).toBe("blob:preview");
    expect(apiFetch).toHaveBeenCalledTimes(1);
    apiFetch.mockResolvedValueOnce(video("v1", MB));
    await act(async () => { button(r, "Upload video").props.onClick(); });
    const [path, options] = apiFetch.mock.calls[1];
    expect(path).toBe("dashboard/salons/s1/videos");
    expect(options.method).toBe("POST");
    expect(options.body.get("video").name).toBe("tour.mp4");
    expect(r.root.findByType("video").props.src).toBe("https://files.test/v1.mp4#t=0.1");
    expect(text(r)).toContain("1 of 3 videos added");
  });

  it("offers no way to add a fourth video", async () => {
    const r = await mount([video("a"), video("b"), video("c")]);
    expect(button(r, "Choose video").props.disabled).toBe(true);
    expect(text(r)).toContain("Delete one to add another");
    await pick(r, fileOf("d.mp4", 1000));
    expect(button(r, "Upload video")).toBeUndefined();
  });

  it("refuses a video that would take the total over 3 MB, and one of another type", async () => {
    const r = await mount([video("a", 2 * MB)]);
    await pick(r, fileOf("b.mp4", 1.5 * MB));
    expect(text(r)).toContain("all your videos together can be up to 3 MB");
    await pick(r, fileOf("b.avi", 1000));
    expect(text(r)).toContain("not a supported video");
    expect(button(r, "Upload video")).toBeUndefined();
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("shows the server's reason when it refuses", async () => {
    const r = await mount([]);
    await pick(r, fileOf("tour.mp4", MB));
    apiFetch.mockRejectedValueOnce(new ApiError("You can add up to 3 videos. Remove one to add another."));
    await act(async () => { button(r, "Upload video").props.onClick(); });
    expect(textOf(r.root.findByProps({ role: "alert" }).props.children)).toContain("up to 3 videos");
  });

  it("deletes only after the owner confirms", async () => {
    const r = await mount([video("a")]);
    window.confirm.mockReturnValueOnce(false);
    await act(async () => { button(r, "Delete video 1").props.onClick(); });
    expect(apiFetch).toHaveBeenCalledTimes(1);
    apiFetch.mockResolvedValueOnce(undefined);
    await act(async () => { button(r, "Delete video 1").props.onClick(); });
    expect(apiFetch).toHaveBeenLastCalledWith("dashboard/salons/s1/videos/a", { method: "DELETE" });
    expect(r.root.findAllByType("video")).toHaveLength(0);
  });
});
