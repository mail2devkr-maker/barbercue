import TestRenderer, { act } from "react-test-renderer";
import { HeroMotion, shouldPlayHeroVideo, splitGreeting } from "../HeroMotion";

describe("splitGreeting", () => {
  it("puts the first word on line one and the rest in gold", () => {
    expect(splitGreeting("Good evening")).toEqual(["Good", "evening"]);
    expect(splitGreeting("Good late night")).toEqual(["Good", "late night"]);
    expect(splitGreeting("Welcome")).toEqual(["Welcome", ""]);
  });
});

describe("shouldPlayHeroVideo", () => {
  it("plays only without reduced motion, data saver or 2G", () => {
    expect(shouldPlayHeroVideo(false, undefined)).toBe(true);
    expect(shouldPlayHeroVideo(false, { effectiveType: "4g" })).toBe(true);
    expect(shouldPlayHeroVideo(true, undefined)).toBe(false);
    expect(shouldPlayHeroVideo(false, { saveData: true })).toBe(false);
    expect(shouldPlayHeroVideo(false, { effectiveType: "2g" })).toBe(false);
    expect(shouldPlayHeroVideo(false, { effectiveType: "slow-2g" })).toBe(false);
  });
});

describe("HeroMotion", () => {
  // Web tests run in the node environment: give the effect a minimal window.
  afterEach(() => {
    delete global.window;
  });

  function render(reduced) {
    global.window = { matchMedia: () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} }) };
    let tree;
    act(() => {
      tree = TestRenderer.create(<HeroMotion />);
    });
    return tree;
  }

  it("always paints the poster and adds a muted, looping, inline video", () => {
    const tree = render(false);
    expect(tree.root.findByType("img").props.src).toBe("/dashboard/hero_poster.jpg");
    const video = tree.root.findByType("video");
    expect(video.props).toMatchObject({ autoPlay: true, muted: true, loop: true, playsInline: true });
    expect(video.props.poster).toBe("/dashboard/hero_poster.jpg");
  });

  it("keeps only the static poster for reduced motion", () => {
    const tree = render(true);
    expect(tree.root.findAllByType("video")).toHaveLength(0);
    expect(tree.root.findByType("img")).toBeTruthy();
  });

  it("falls back to the poster when the video fails", () => {
    const tree = render(false);
    act(() => {
      tree.root.findByType("video").props.onError();
    });
    expect(tree.root.findAllByType("video")).toHaveLength(0);
  });
});
