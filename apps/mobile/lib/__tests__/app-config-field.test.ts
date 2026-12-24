/// <reference types="jest" />
// eslint-disable-next-line @typescript-eslint/no-require-imports
const appConfig = require('../../app.config.js') as (i: { config: unknown }) => { plugins: unknown[] };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { expo } = require('../../app.json') as { expo: { plugins: unknown[] } };
const options = (c: { plugins: unknown[] }, name: string) => (c.plugins.find((p) => Array.isArray(p) && p[0] === name) as [string, Record<string, unknown>])[1];

describe('native settings for field tracking', () => {
  afterEach(() => { delete process.env.FASTQUE_FIELD_TRACKING_BUILD; });
  it('leaves ordinary builds exactly as they are', () => expect(appConfig({ config: expo })).toBe(expo));
  it('adds the location service, but never the "always" permission', () => {
    process.env.FASTQUE_FIELD_TRACKING_BUILD = 'true';
    const c = appConfig({ config: expo });
    expect(options(c, 'expo-location')).toMatchObject({ isIosBackgroundLocationEnabled: true, isAndroidForegroundServiceEnabled: true, isAndroidBackgroundLocationEnabled: false });
    expect(options(c, 'expo-camera')).toMatchObject({ recordAudioAndroid: false });
    expect(c.plugins).toHaveLength(expo.plugins.length);
  });
});
