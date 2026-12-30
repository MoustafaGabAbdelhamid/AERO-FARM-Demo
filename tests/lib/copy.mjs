// The throwaway copy of the server: Supabase in Docker, with its own name and its own ports. It can't
// touch a developer's own local database (project "app", ports 543xx), and it never uses the cloud:
// the folder that knows the cloud project (supabase/.temp) isn't copied.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const NAME = "aerofarm-tests";
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const WORK = join(tmpdir(), NAME);
const NOTE = fileURLToPath(new URL("../.copy.json", import.meta.url));
// Not needed for the tests, and memory is tight.
const LEAVE_OUT = "studio,mailpit,realtime,imgproxy,logflare,vector,supavisor,postgres-meta";

function supabase(...args) {
  const r = spawnSync("npx", ["-y", "supabase@3.7.0", "--workdir", `"${WORK}"`, ...args], { encoding: "utf8", shell: true });
  if (r.status !== 0) throw new Error(`supabase ${args[0]} failed:\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}

function prepareFolder() {
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(WORK, { recursive: true });
  cpSync(join(ROOT, "supabase"), join(WORK, "supabase"), {
    recursive: true,
    filter: (path) => !/[\\/]supabase[\\/]\.(temp|branches|env)/.test(path),
  });
  const file = join(WORK, "supabase", "config.jsonc");
  const config = readFileSync(file, "utf8")
    .replace(/"project_id":\s*"[^"]*"/, `"project_id": "${NAME}"`)
    .replace(/("(?:port|shadow_port)":\s*)543(\d\d)/g, "$1553$2")
    .replace(/("inspector_port":\s*)8083/, "$18193");
  if (!config.includes(NAME) || /"port":\s*543/.test(config)) throw new Error("The copy would use the developer's own ports");
  writeFileSync(file, config);
}

/** Starts an empty copy and remembers its address. */
export function start() {
  prepareFolder();
  supabase("start", "-x", LEAVE_OUT);
  const s = JSON.parse(supabase("status", "-o", "json").replace(/^[^{]*/, ""));
  const copy = { kind: "supabase", url: s.API_URL, publicKey: s.PUBLISHABLE_KEY ?? s.ANON_KEY, secretKey: s.SECRET_KEY ?? s.SERVICE_ROLE_KEY };
  writeFileSync(NOTE, JSON.stringify(copy, null, 2));
  return copy;
}

/** Removes the copy with everything in it. */
export function remove() {
  if (existsSync(WORK)) supabase("stop", "--no-backup");
  rmSync(WORK, { recursive: true, force: true });
  rmSync(NOTE, { force: true });
}

export const running = () => (existsSync(NOTE) ? JSON.parse(readFileSync(NOTE, "utf8")) : null);

/** SQL as the owner of the database, for made-up data that no screen can make. */
export const sql = (text) =>
  execFileSync("docker", ["exec", "-i", `supabase_db_${NAME}`, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-qAt"], { input: text, encoding: "utf8" });
