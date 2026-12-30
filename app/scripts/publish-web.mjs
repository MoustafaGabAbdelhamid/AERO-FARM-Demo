// Builds the web app on this laptop and releases it to Vercel: npm run publish:web
//   --no-deploy   only builds it, to look at the result first
// The Vercel project isn't linked to GitHub on purpose: this repository is public, and the web app's
// address shouldn't be. First time on a laptop: npx vercel@latest login, then npx vercel@latest link.
// `vercel build` isn't used, because on Windows it needs the right to make symbolic links. The web app
// is only plain files, so they go straight into the folder that `vercel deploy --prebuilt` uploads.
import { execSync } from "node:child_process";
import { existsSync, rmSync, writeFileSync } from "node:fs";

const OUT = ".vercel/output";
// The website asks its own address (/api), and Vercel passes that on to the backend. So the login cookie
// belongs to one site, which Safari needs too. The backend's address is in the private server/.env.release.
process.loadEnvFile(new URL("../../server/.env.release", import.meta.url));
const BACKEND = new URL(process.env.BACKEND_URL).origin;
const env = { ...process.env, EXPO_PUBLIC_API_URL: "/api" };
for (const name of ["LOGIN_SECRET", "BACKUP_PASSWORD", "BACKUP_KEY", "DATABASE_PASSWORD"]) delete env[name]; // the build doesn't need them
const run = (command) => execSync(command, { stdio: "inherit", env });

if (!existsSync(".vercel/project.json")) {
  console.error("This folder isn't linked to the Vercel project. Run: npx vercel@latest link");
  process.exit(1);
}

rmSync(OUT, { recursive: true, force: true });
run(`npx expo export --clear --platform web --output-dir ${OUT}/static`);

const forever = { "Cache-Control": "public, max-age=31536000, immutable" };
writeFileSync(
  `${OUT}/config.json`,
  JSON.stringify(
    {
      version: 3,
      routes: [
        {
          src: "/(.*)",
          headers: {
            "X-Robots-Tag": "noindex, nofollow",
            "X-Frame-Options": "DENY",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
          },
          continue: true,
        },
        // These file names change with their content, so a browser can keep them.
        { src: "/(_expo/static|assets)/(.*)", headers: forever, continue: true },
        { src: "/api/(.*)", dest: `${BACKEND}/$1` },
        { handle: "filesystem" },
        // A missing file is an error; every other address is a page of the app.
        { src: "/(_expo|assets)/(.*)", status: 404 },
        { src: "/(.*)", dest: "/index.html" },
      ],
    },
    null,
    2,
  ),
);

if (!process.argv.includes("--no-deploy")) run("npx vercel@latest deploy --prebuilt --prod --yes");
