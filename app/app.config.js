// app.json holds the settings. This adds what differs between the two ways to run the app on a phone:
//   Expo Go (iPhones, and everybody until now)   updates fit by the Expo version
//   installed on Android (npm run build:android)  updates fit only the exact build they were made for
// Keys come from outside: GOOGLE_MAPS_KEY (without it Android draws our own map, see lib/ownMap.ts) and
// google-services.json from Firebase (without it there are no push messages). Neither is in the repository.
// PHONE_CHANNEL is where the installed app looks for updates. Its name is random and private: the project ID in
// app.json is public, and with a name that can be guessed anybody could download the app.
const { existsSync } = require("node:fs");

module.exports = ({ config }) => {
  if (process.env.APP_BUILD !== "installed") return config;
  const firebase = process.env.GOOGLE_SERVICES_JSON ?? "./google-services.json";
  return {
    ...config,
    runtimeVersion: { policy: "fingerprint" },
    updates: { ...config.updates, requestHeaders: { "expo-channel-name": process.env.PHONE_CHANNEL ?? "none" } },
    ...(process.env.GOOGLE_MAPS_KEY ? { extra: { ...config.extra, hasGoogleMap: true } } : null),
    android: {
      ...config.android,
      ...(existsSync(firebase) ? { googleServicesFile: firebase } : null),
      ...(process.env.GOOGLE_MAPS_KEY ? { config: { googleMaps: { apiKey: process.env.GOOGLE_MAPS_KEY } } } : null),
    },
  };
};
