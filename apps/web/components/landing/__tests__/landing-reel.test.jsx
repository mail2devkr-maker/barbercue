import React, { act } from 'react';
import TestRenderer from 'react-test-renderer';
import { LandingReel } from '../MarketplaceControls';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('next/image', () => ({ __esModule: true, default: () => null }));

const clips = [
  { id: 'a', url: '/a.mp4' },
  { id: 'b', url: '/b.mp4' },
  { id: 'c', url: '/c.mp4' },
];

function render(videos) {
  const nodes = [];
  const createNodeMock = (element) => {
    if (element.type !== 'video') return null;
    const node = { currentTime: 5, play: jest.fn(() => Promise.resolve()), pause: jest.fn() };
    nodes.push(node);
    return node;
  };
  let tree;
  act(() => {
    tree = TestRenderer.create(<LandingReel videos={videos} />, { createNodeMock });
  });
  return { tree, nodes };
}

beforeAll(() => {
  global.matchMedia = jest.fn(() => ({ matches: false, addEventListener: jest.fn(), removeEventListener: jest.fn() }));
});
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const videosOf = (tree) => tree.root.findAllByType('video');

describe('LandingReel (one continuous video)', () => {
  it('keeps the next clip loaded behind the visible one, so a switch never shows a blank frame', () => {
    const { tree } = render(clips);
    const [front, back] = videosOf(tree);
    expect(front.props.src).toBe('/a.mp4');
    expect(front.props.className).toBe('reelFront');
    expect(back.props.src).toBe('/b.mp4');
    expect(back.props.className).toBe('reelBack');
    expect(back.props.preload).toBe('auto');
  });

  it('starts the next clip and fades it in just before the current one ends', () => {
    const { tree, nodes } = render(clips);
    act(() => { videosOf(tree)[0].props.onTimeUpdate({ currentTarget: { duration: 10, currentTime: 9.7 } }); });
    const [first, second] = videosOf(tree);
    expect(nodes[1].play).toHaveBeenCalled();
    expect(second.props.className).toBe('reelFront');
    expect(first.props.className).toBe('reelBack');
    // After the blend, the old element is parked on the clip after the new one.
    act(() => { jest.advanceTimersByTime(1000); });
    expect(videosOf(tree)[0].props.src).toBe('/c.mp4');
    expect(videosOf(tree)[1].props.src).toBe('/b.mp4');
  });

  it('does not switch early, and does not bounce back while the blend is still running', () => {
    const { tree, nodes } = render(clips);
    act(() => { videosOf(tree)[0].props.onTimeUpdate({ currentTarget: { duration: 10, currentTime: 4 } }); });
    expect(videosOf(tree)[0].props.className).toBe('reelFront');
    act(() => { videosOf(tree)[0].props.onTimeUpdate({ currentTarget: { duration: 10, currentTime: 9.8 } }); });
    expect(videosOf(tree)[1].props.className).toBe('reelFront');
    // The hidden (old) clip ignores updates, and the new front cannot trigger a second switch mid-blend.
    expect(videosOf(tree)[0].props.onTimeUpdate).toBeUndefined();
    const oldPlays = nodes[0].play.mock.calls.length;
    act(() => { videosOf(tree)[1].props.onTimeUpdate({ currentTarget: { duration: 0.5, currentTime: 0.4 } }); });
    expect(nodes[0].play.mock.calls.length).toBe(oldPlays);
    expect(videosOf(tree)[1].props.className).toBe('reelFront');
    expect(nodes[1].play).toHaveBeenCalled();
  });

  it('falls back to the ended event when the browser skips the last time update', () => {
    const { tree } = render(clips);
    act(() => { videosOf(tree)[0].props.onEnded(); });
    expect(videosOf(tree)[1].props.className).toBe('reelFront');
  });

  it('a single clip just loops, with one video element', () => {
    const { tree } = render([clips[0]]);
    const all = videosOf(tree);
    expect(all).toHaveLength(1);
    expect(all[0].props.loop).toBe(true);
  });

  it('still plays, with a visible Pause button, when the device asks for reduced motion (Windows laptop, 14 Dec 2026)', () => {
    global.matchMedia = jest.fn(() => ({ matches: true, addEventListener: jest.fn(), removeEventListener: jest.fn() }));
    try {
      const { tree, nodes } = render(clips);
      const [front] = videosOf(tree);
      expect(front.props.autoPlay).toBe(true);
      expect(nodes[0].play).toHaveBeenCalled();
      const button = tree.root.findByType('button');
      expect(button.props.children).toEqual(expect.stringContaining('Pause'));
    } finally {
      global.matchMedia = jest.fn(() => ({ matches: false, addEventListener: jest.fn(), removeEventListener: jest.fn() }));
    }
  });
});
