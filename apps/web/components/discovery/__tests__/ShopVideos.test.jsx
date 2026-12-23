import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { ShopVideos } from "../ShopVideos";

it("shows every shop video with controls, and never plays one by itself", async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const videos = [{ id: "a", url: "https://files.test/a.mp4" }, { id: "b", url: "https://files.test/b.webm" }];
  let r;
  await act(async () => { r = TestRenderer.create(<ShopVideos videos={videos} salonName="Studio" />); });
  const shown = r.root.findAllByType("video").map((v) => v.props);
  expect(shown.map((p) => p.src)).toEqual(["https://files.test/a.mp4#t=0.1", "https://files.test/b.webm#t=0.1"]);
  for (const p of shown) {
    expect(p.controls).toBe(true);
    expect(p.playsInline).toBe(true);
    expect(p.autoPlay).toBeUndefined();
  }
  expect(shown[0]["aria-label"]).toBe("Studio, video 1 of 2");
});
