import { act, createElement } from 'react';
import TestRenderer from 'react-test-renderer';
import { apiFetch } from '../api';
import { useHasSalonRequests } from '../use-has-salon-requests';

jest.mock('../api', () => ({ apiFetch: jest.fn() }));
jest.mock('@react-navigation/native', () => ({ useFocusEffect: (run: () => void) => jest.requireActual('react').useEffect(run, [run]) }));
const api = apiFetch as jest.Mock;

async function seen(): Promise<boolean> {
  let value = false;
  const Probe = () => { value = useHasSalonRequests(); return null; };
  let tree: ReturnType<typeof TestRenderer.create> | null = null;
  await act(async () => { tree = TestRenderer.create(createElement(Probe)); });
  await act(async () => tree?.unmount());
  return value;
}

describe('"Salon requests" in the menu', () => {
  it('is there only for a customer who has asked a salon', async () => {
    api.mockResolvedValue([{ id: 'r1' }]);
    expect(await seen()).toBe(true);
    api.mockResolvedValue([]);
    expect(await seen()).toBe(false);
  });
  it('is not there while requests are switched off or the server cannot be reached', async () => {
    api.mockRejectedValue(new Error('Not available.'));
    expect(await seen()).toBe(false);
    api.mockResolvedValue({ error: {} });
    expect(await seen()).toBe(false);
  });
});
