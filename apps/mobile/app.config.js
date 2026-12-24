/**
 * iOS-only native configuration. Android continues to consume app.json unchanged.
 * The iOS client ID is a public OAuth identifier, not a credential.
 */
function googleIosUrlScheme(clientId) {
  const id = (clientId || '').trim();
  const match = /^([0-9]+-[A-Za-z0-9_-]+)\.apps\.googleusercontent\.com$/.exec(id);
  return match ? `com.googleusercontent.apps.${match[1]}` : null;
}

function withIosGoogleUrlScheme(plugins, iosUrlScheme) {
  let found = false;
  const updated = (plugins || []).map((plugin) => {
    const name = Array.isArray(plugin) ? plugin[0] : plugin;
    if (name !== 'react-native-nitro-google-signin') return plugin;

    found = true;
    const existingOptions = Array.isArray(plugin) && plugin[1] && typeof plugin[1] === 'object' ? plugin[1] : {};
    return [name, { ...existingOptions, iosUrlScheme }];
  });

  if (!found) {
    throw new Error('FastQue iOS build requires the react-native-nitro-google-signin config plugin.');
  }
  return updated;
}

function withIosAppleSignIn(config) {
  const plugins = [...(config.plugins || [])];
  if (!plugins.some((plugin) => (Array.isArray(plugin) ? plugin[0] : plugin) === 'expo-apple-authentication')) {
    plugins.push('expo-apple-authentication');
  }
  return {
    ...config,
    ios: { ...(config.ios || {}), usesAppleSignIn: true },
    plugins,
  };
}

/**
 * Field sales tracking (docs/field-tracking/): lets the location service keep running while the app is
 * minimised, during working hours only. Off by default, so ordinary builds keep today's permissions.
 * "Always" location (ACCESS_BACKGROUND_LOCATION) is deliberately never requested.
 */
function withFieldTracking(config) {
  const extra = {
    'expo-location': {
      locationWhenInUsePermission:
        'FastQue uses your location to show nearby barbershops. For FastQue field sales employees it also records work visits during working hours.',
      isIosBackgroundLocationEnabled: true,
      isAndroidForegroundServiceEnabled: true,
      isAndroidBackgroundLocationEnabled: false,
    },
    'expo-camera': {
      cameraPermission:
        'FastQue uses the camera to read product barcodes when you add stock (no photo is saved), and for FastQue field sales employees to photograph the salon they visit.',
    },
  };
  return {
    ...config,
    plugins: (config.plugins || []).map((plugin) => {
      const [name, options] = Array.isArray(plugin) ? plugin : [plugin, {}];
      return extra[name] ? [name, { ...options, ...extra[name] }] : plugin;
    }),
  };
}

module.exports = ({ config: base }) => {
  const config = process.env.FASTQUE_FIELD_TRACKING_BUILD === 'true' ? withFieldTracking(base) : base;
  if (process.env.FASTQUE_IOS_BUILD !== 'true') return config;

  const iosUrlScheme = googleIosUrlScheme(process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID);
  if (!iosUrlScheme) {
    throw new Error('FastQue iOS build requires EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID to be a valid Google iOS OAuth client ID.');
  }

  return withIosAppleSignIn({
    ...config,
    plugins: withIosGoogleUrlScheme(config.plugins, iosUrlScheme),
  });
};

module.exports.googleIosUrlScheme = googleIosUrlScheme;
module.exports.withIosGoogleUrlScheme = withIosGoogleUrlScheme;
module.exports.withIosAppleSignIn = withIosAppleSignIn;
module.exports.withFieldTracking = withFieldTracking;
