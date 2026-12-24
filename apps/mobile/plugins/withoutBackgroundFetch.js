/**
 * Having expo-task-manager installed makes Expo add the iOS "fetch" background mode to every build.
 * FastQue does not use background fetch, and App Review questions unused background modes, so it is
 * removed again. Field tracking needs only "location", which app.config.js adds to its own builds.
 */
const { withInfoPlist } = require('expo/config-plugins');

module.exports = (config) =>
  withInfoPlist(config, (c) => {
    const modes = (c.modResults.UIBackgroundModes || []).filter((mode) => mode !== 'fetch');
    if (modes.length) c.modResults.UIBackgroundModes = modes;
    else delete c.modResults.UIBackgroundModes;
    return c;
  });
