import { render } from '@testing-library/react-native';
import { GradientView } from '../GradientView';

// Owner report (16 Dec): buttons showed a "grid" of thin lines between gradient strips on Android.
it('overlaps opaque gradient strips so no seam can show between them', async () => {
  const screen = await render(<GradientView colors={['#ff2d95', '#ff7a45']} />);
  const strips = screen.getAllByTestId('gradient-strip', { includeHiddenElements: true });
  expect(strips.length).toBeGreaterThan(1);
  for (const strip of strips) expect(strip).toHaveStyle({ position: 'absolute', right: 0, bottom: 0 });
});
