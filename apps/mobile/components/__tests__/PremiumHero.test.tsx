import { AccessibilityInfo } from 'react-native';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { PremiumHero, splitGreeting } from '../dashboard/PremiumHero';

type Listener = (payload?: unknown) => void;

jest.mock('expo-video', () => {
  const listeners = new Map<string, Set<Listener>>();
  const player = {
    loop: false,
    muted: false,
    play: jest.fn(),
    addListener: (event: string, cb: Listener) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(cb);
      return { remove: () => listeners.get(event)?.delete(cb) };
    },
  };
  const { View } = require('react-native');
  const { createElement: h } = require('react');
  return {
    useVideoPlayer: (_source: unknown, setup?: (p: typeof player) => void) => {
      setup?.(player);
      return player;
    },
    VideoView: (props: { testID?: string }) => h(View, { testID: props.testID }),
    __emit: (event: string, payload?: unknown) => listeners.get(event)?.forEach((cb) => cb(payload)),
    __player: player,
  };
});

const { __emit, __player } = require('expo-video') as { __emit: (e: string, p?: unknown) => void; __player: { loop: boolean; muted: boolean; play: jest.Mock } };

describe('splitGreeting', () => {
  it('puts the first word on line one and the rest in gold', () => {
    expect(splitGreeting('Good evening')).toEqual(['Good', 'evening']);
    expect(splitGreeting('शुभ संध्या')).toEqual(['शुभ', 'संध्या']);
    expect(splitGreeting('Welcome')).toEqual(['Welcome', '']);
  });
});

// The banner media is hidden from screen readers (decorative), so queries must include hidden nodes.
const HIDDEN = { includeHiddenElements: true };

describe('PremiumHero', () => {
  afterEach(() => jest.restoreAllMocks());

  it('shows the greeting and plays a muted looping clip', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    await render(<PremiumHero eyebrow="DASHBOARD" greeting="Good evening" subtitle="Ready for your next great look?" />);
    expect(screen.getByText('Good')).toBeTruthy();
    expect(screen.getByText('evening!')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('hero-motion-video', HIDDEN)).toBeTruthy());
    expect(__player).toMatchObject({ loop: true, muted: true });
    expect(__player.play).toHaveBeenCalled();
  });

  it('keeps only the still image when reduce motion is on', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    await render(<PremiumHero eyebrow="DASHBOARD" greeting="Welcome" subtitle="x" />);
    expect(screen.getByText('Welcome!')).toBeTruthy();
    await act(async () => {});
    expect(screen.queryByTestId('hero-motion-video', HIDDEN)).toBeNull();
  });

  it('drops the video and keeps the still image when playback fails', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    await render(<PremiumHero eyebrow="DASHBOARD" greeting="Good morning" subtitle="x" />);
    await waitFor(() => expect(screen.getByTestId('hero-motion-video', HIDDEN)).toBeTruthy());
    await act(async () => { __emit('statusChange', { status: 'error' }); });
    expect(screen.queryByTestId('hero-motion-video', HIDDEN)).toBeNull();
  });
});
