/// <reference types="jest" />
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, ScrollView } from 'react-native';
import { popularServiceById } from '@barbercue/shared';
import { Slides } from '../../time/Slides';
import { SLIDES, slideHref } from '../../time/slide-data';
import { appScreenFor } from '../time-routes';

const mockGo = jest.fn();
jest.mock('../../time/go', () => ({ useGo: () => mockGo }));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('../language-context', () => ({ useLanguage: () => ({ language: 'ENGLISH' }) }));

describe('the services at the top of home', () => {
  it.each(SLIDES.map((s) => [s.id, s] as const))('%s opens Explore with that service, for a guest and for a customer', (_, slide) => {
    for (const signedIn of [false, true]) {
      expect(appScreenFor(slideHref(slide), signedIn)).toEqual({
        name: 'TimeExplore',
        params: 'popular' in slide.wish ? { popularService: slide.wish.popular, when: 'now' } : { service: slide.wish.text, when: 'now' },
      });
    }
    if ('popular' in slide.wish) expect(popularServiceById(slide.wish.popular)).toBeDefined();
  });

  describe('on the screen', () => {
    let scrollTo: jest.SpyInstance;
    beforeEach(() => {
      jest.useFakeTimers();
      mockGo.mockClear();
      scrollTo = jest.spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo').mockImplementation(() => undefined);
      scrollTo.mockClear();
      jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
    });
    afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

    it('opens the service that is tapped', async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
      await render(<Slides />);
      await act(async () => undefined);
      await fireEvent.press(screen.getAllByLabelText('Facial. See the salons near you')[0]!);
      expect(mockGo).toHaveBeenCalledWith('/search?popularService=facial&when=now');
    });

    it('moves on by itself', async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
      await render(<Slides />);
      await act(async () => undefined);
      await act(async () => { jest.advanceTimersByTime(4100); });
      expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ animated: true }));
    });

    it('stands still for someone who asked for less motion', async () => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
      await render(<Slides />);
      await act(async () => undefined);
      await act(async () => { jest.advanceTimersByTime(20_000); });
      expect(scrollTo).not.toHaveBeenCalled();
    });
  });
});
