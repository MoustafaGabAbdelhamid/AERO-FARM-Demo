// What Railway runs. Look at the changes with `npx @railway/cli config plan`, make them with `config apply`.
// The settings with keys (see .env.example) are only on Railway, never in this file.
import { defineRailway, image, project, service, volume } from "railway/iac";

export default defineRailway(() => {
  const alerts = { usage: { "80": {}, "95": {}, "100": {} } };
  const dbVolume = volume("farm-database", { alerts, allowOnlineResize: true, region: "ams", sizeMB: 500 });
  const backendVolume = volume("farm-files", { alerts, allowOnlineResize: true, region: "ams", sizeMB: 500 });

  // No address on the internet: only the backend reaches it.
  const db = service("db", {
    source: image("postgis/postgis:17-3.5"),
    // PostgreSQL's change log may grow to 1 GB by itself. That would fill a small disk and stop the database.
    start: "docker-entrypoint.sh postgres -c max_wal_size=64MB -c min_wal_size=32MB -c shared_buffers=64MB",
    replicas: { ams: 1 },
    volumeMounts: { "/var/lib/postgresql/data": dbVolume },
  });

  const backend = service("backend", {
    build: { builder: "DOCKERFILE", dockerfilePath: "Dockerfile" },
    healthcheck: "/v1/health",
    healthcheckTimeout: 120,
    deploy: { restartPolicyType: "ALWAYS" },
    replicas: { ams: 1 },
    volumeMounts: { "/data": backendVolume },
  });

  return project("aerofarm", { variables: { managed: false }, resources: [db, backend, dbVolume, backendVolume] });
});
