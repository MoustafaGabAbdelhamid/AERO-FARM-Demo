// The real app in a real browser at phone size, talking only to the test copy.
import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

import { onlyLocal } from "./address.mjs";
import { sql } from "./copy-ours.mjs";
import { running } from "./copy.mjs";
import { PASSWORD } from "../made-up/data.mjs";

const APP = fileURLToPath(new URL("../../app/", import.meta.url));
const OUT_WEB = join(tmpdir(), "aerofarm-tests-web");
const OUT_PHONE = join(tmpdir(), "aerofarm-tests-phone"); // the same app as on an Android phone: it works without internet
const SHOTS = fileURLToPath(new URL("../shots/", import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".ico": "image/x-icon", ".ttf": "font/ttf", ".css": "text/css" };

/** Builds the web app. These settings win over app/.env.local. */
export function build({ asPhone = false } = {}) {
  const OUT = asPhone ? OUT_PHONE : OUT_WEB;
  rmSync(OUT, { recursive: true, force: true });
  const r = spawnSync("npx", ["expo", "export", "--platform", "web", "--output-dir", `"${OUT}"`], {
    cwd: APP,
    shell: true,
    encoding: "utf8",
    env: { ...process.env, EXPO_PUBLIC_API_URL: "/api", EXPO_PUBLIC_OFFLINE: asPhone ? "on" : "off" },
  });
  if (r.status !== 0 || !existsSync(join(OUT, "index.html"))) throw new Error(`The web app couldn't be built:\n${r.stdout}\n${r.stderr}`);
}

/** Serves the built app and opens browsers for it. Every address outside this computer is blocked. */
export async function open({ asPhone = false } = {}) {
  const OUT = asPhone ? OUT_PHONE : OUT_WEB;
  const backend = onlyLocal(running().url);
  const server = http.createServer(async (request, response) => {
    // As on Vercel: everything under /api goes to the backend, so its cookie belongs to this address.
    if (request.url.startsWith("/api/")) {
      const passed = http.request(backend + request.url.slice(4), { method: request.method, headers: request.headers }, (answer) => {
        response.writeHead(answer.statusCode, answer.headers);
        answer.pipe(response);
      });
      passed.on("error", () => response.writeHead(502).end());
      return void request.pipe(passed);
    }
    let file = join(OUT, decodeURIComponent(new URL(request.url, "http://x").pathname));
    if (!file.startsWith(OUT) || !(await stat(file).then((s) => s.isFile(), () => false))) file = join(OUT, "index.html");
    response.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream", "Cache-Control": "no-store" });
    response.end(await readFile(file));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${server.address().port}`;
  // Edge is part of Windows; Chrome is on GitHub's computers.
  const browser = await chromium.launch({ channel: process.platform === "win32" ? "msedge" : "chrome" });

  return {
    async phone({ language = "en", dark = false, width = 390, height = 844, at = null } = {}) {
      const context = await browser.newContext({
        viewport: { width, height },
        locale: language === "ar" ? "ar-EG" : "en-GB",
        colorScheme: dark ? "dark" : "light",
        ...(at ? { geolocation: { latitude: at[0], longitude: at[1], accuracy: 5 }, permissions: ["geolocation"] } : {}),
      });
      const outside = [];
      await context.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.hostname === "127.0.0.1" || ["data:", "blob:"].includes(url.protocol)) return route.continue();
        if (url.hostname === "services.arcgisonline.com") return process.env.AF_TILES ? route.continue() : route.abort(); // the pictures of the map: not needed here
        outside.push(url.hostname);
        return route.abort();
      });
      const page = await context.newPage();
      const problems = [];
      page.on("pageerror", (e) => problems.push(e.message));
      return {
        page,
        outside,
        problems,
        /** Cuts or gives back the connection to the backend. The pages themselves are in the phone. */
        signal: (on) => (on ? context.unroute("**/api/**") : context.route("**/api/**", (route) => route.abort())),
        go: async (path) => {
          await page.goto(base + path);
          await page.evaluate(() => document.fonts.ready);
        },
        /** As a person who has used the app before, on a phone of any language. firstTime: exactly as the person is. */
        logIn: async (username, password = PASSWORD, { firstTime = false } = {}) => {
          if (!firstTime) sql(`update public.profiles set language = null, seen_welcome = true where username = '${username}'`);
          await page.goto(`${base}/login`);
          await page.locator("input").nth(0).fill(username);
          await page.locator("input").nth(1).fill(password);
          await page.getByRole("button", { name: /^\u200f?(Log in|دخول)$/ }).click();
        },
        shot: (name) => page.screenshot({ path: join(SHOTS, `${name}.png`) }),
        close: () => context.close(),
      };
    },
    close: async () => {
      await browser.close();
      server.close();
    },
  };
}

/** Only what is on the open page. The pages of the other tabs stay loaded behind it, closed to people (inert). */
export const onTop = (page, found) => found.and(page.locator(":not([inert] *)")).filter({ visible: true });

/** Waits until a text can really be read: inside the window, not only somewhere in the page. */
export async function readable(page, text, timeout = 10_000) {
  const found = onTop(page, page.getByText(text)).first();
  await found.waitFor({ timeout });
  const size = page.viewportSize();
  let box;
  // A panel may still be moving.
  for (const until = Date.now() + 3000; Date.now() < until; await page.waitForTimeout(100)) {
    box = await found.boundingBox();
    if (box && box.y >= 0 && box.x >= -1 && box.y + box.height <= size.height && box.x + box.width <= size.width + 1) return found;
  }
  throw new Error(`"${text}" is outside the window: ${JSON.stringify(box)}`);
}
