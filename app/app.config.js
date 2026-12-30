// app.json holds the settings. This adds what differs between the two ways to run the app on a phone:
//   Expo Go (iPhones, and everybody until now)   updates fit by the Expo version
//   installed on Android (npm run build:android)  updates fit only the exact build they were made for
// Keys come from outside: GOOGLE_MAPS_KEY (without it Android draws our own map, see lib/ownMap.ts) and
// google-services.json from Firebase (without it there are no push messages). Neither is in the repository.
const { existsSync } = require("node:fs");

module.exports = ({ config }) => {
  if (process.env.APP_BUILD !== "installed") return config;
  const firebase = process.env.GOOGLE_SERVICES_JSON ?? "./google-services.json";
  return {
    ...config,
    runtimeVersion: { policy: "fingerprint" },
    android: {
      ...config.android,
      ...(existsSync(firebase) ? { googleServicesFile: firebase } : null),
      ...(process.env.GOOGLE_MAPS_KEY ? { config: { googleMaps: { apiKey: process.env.GOOGLE_MAPS_KEY } } } : null),
    },
  };
};
