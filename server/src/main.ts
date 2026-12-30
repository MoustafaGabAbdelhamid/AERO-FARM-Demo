// Starts the backend: brings the database up to date, then answers requests.
import { serve } from "@hono/node-server";

import { app } from "./app.ts";
import { config } from "./config.ts";
import { pool } from "./db.ts";
import { migrate } from "./migrate.ts";

await migrate();
const server = serve({ fetch: app.fetch, port: config.port, hostname: process.env.HOST ?? "0.0.0.0" }, (at) => console.log(`backend: port ${at.port}`));
// Longer than a proxy in front keeps its connections: otherwise it sends a request into a closed one.
(server as import("node:http").Server).keepAliveTimeout = 75_000;
const stopWorker = config.worker ? (await import("./worker.ts")).startWorker() : async () => {};

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    server.close();
    await stopWorker();
    await pool.end();
    process.exit(0);
  });
