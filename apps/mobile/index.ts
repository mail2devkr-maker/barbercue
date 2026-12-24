import { registerRootComponent } from 'expo';

import App from './App';
import { defineFieldTask } from './lib/field/field-tracking';

// Must happen while the code loads: the phone may start the app only to deliver a work location.
defineFieldTask();

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
