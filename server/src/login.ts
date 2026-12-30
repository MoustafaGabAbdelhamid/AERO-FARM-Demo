// Logins: username and password, made only by the admin. Better Auth keeps the sessions; none of its own
// addresses are open to the internet, only ours (/v1/login, /v1/logout).
import bcrypt from "bcryptjs";
import { betterAuth } from "better-auth";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { bearer, username } from "better-auth/plugins";
import { randomBytes } from "node:crypto";
import pg from "pg";

import { config } from "./config.ts";
import { owner, together } from "./db.ts";

const DAY = 86_400;
export const USERNAME = /^[a-z0-9][a-z0-9._-]{2,29}$/;

export const auth = betterAuth({
  database: new pg.Pool({ connectionString: config.database, max: 4, options: "-c search_path=login" }),
  secret: config.secret,
  baseURL: config.https ? "https://aerofarm.invalid" : `http://127.0.0.1:${config.port}`,
  emailAndPassword: {
    enabled: true,
    disableSignUp: true, // nobody makes their own account
    password: {
      hash: hashPassword,
      // Passwords from before the move are stored the way Supabase did it (bcrypt).
      verify: ({ hash, password }) => (hash.startsWith("$2") ? bcrypt.compare(password, hash) : verifyPassword({ hash, password })),
    },
  },
  session: { expiresIn: 90 * DAY, updateAge: DAY }, // renewed with use, once a day
  plugins: [username({ usernameValidator: (name) => USERNAME.test(name) }), bearer()],
  advanced: { database: { generateId: "uuid" }, useSecureCookies: config.https },
  rateLimit: { enabled: false }, // ours counts per username, see below
  telemetry: { enabled: false },
  logger: { level: "error" },
});

// ---- Guessing passwords -----------------------------------------------------------------------

const TRIES = { username: 8, address: 40 }; // wrong passwords in 15 minutes
const forgetOld = () => owner("delete from login.wrong_tries where at < now() - interval '15 minutes'");

async function tooMany(name: string, address: string | null): Promise<boolean> {
  await forgetOld();
  const [r] = await owner("select count(*) filter (where username = $1)::int as name, count(*) filter (where address = $2)::int as address from login.wrong_tries", [name, address]);
  return r!.name >= TRIES.username || (address !== null && r!.address >= TRIES.address);
}

// ---- Logging in and out -------------------------------------------------------------------------

export type LogInAnswer = { ok: true; person: string; token: string; cookie: string[] } | { ok: false; why: "bad_login" | "too_many_tries" };

export async function logIn(name: string, password: string, from: { address: string | null; headers: Headers }): Promise<LogInAnswer> {
  const user = name.trim().toLowerCase();
  if (await tooMany(user, from.address)) return { ok: false, why: "too_many_tries" };
  try {
    const { headers, response } = await auth.api.signInUsername({ body: { username: user, password, rememberMe: true }, headers: from.headers, returnHeaders: true });
    if (!response?.token) throw new Error("no session");
    await owner("delete from login.wrong_tries where username = $1", [user]);
    return { ok: true, person: response.user.id, token: headers.get("set-auth-token") ?? response.token, cookie: headers.getSetCookie() };
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    if (status === undefined || status >= 500) throw e;
    await owner("insert into login.wrong_tries (username, address) values ($1, $2)", [user, from.address]);
    return { ok: false, why: "bad_login" };
  }
}

export async function logOut(headers: Headers): Promise<string[]> {
  const { headers: out } = await auth.api.signOut({ headers, returnHeaders: true });
  return out.getSetCookie();
}

/** Who sent this request? The browser sends a cookie that scripts can't read, the phone a key. */
export async function whoIs(headers: Headers): Promise<{ id: string; cookie: string[] } | null> {
  const { headers: out, response } = await auth.api.getSession({ headers, returnHeaders: true });
  return response ? { id: response.user.id, cookie: out.getSetCookie() } : null;
}

// ---- Making logins ------------------------------------------------------------------------------

// Letters and digits that can't be mixed up when read aloud or typed (no i, l, o, 0, 1).
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export function newPassword(length = 10): string {
  let out = "";
  while (out.length < length) for (const b of randomBytes(16)) if (b < 248 && out.length < length) out += ALPHABET[b % 31]; // 248 = 8 x 31: every letter as likely
  return out;
}

export type NewPerson = { fullName: string; role: string; username: string; phone: string | null };

/** The login and the person, together. Throws "username_taken". */
export async function makePerson(p: NewPerson, password: string): Promise<string> {
  const hash = await hashPassword(password);
  try {
    return await together(async (ask) => {
      const [user] = await ask('insert into login."user" (name, email, username, "displayUsername", "emailVerified") values ($1, $2, $3, $3, true) returning id', [
        p.fullName,
        `${p.username}@people.aerofarm.invalid`, // Better Auth wants an address; this one can never receive mail
        p.username,
      ]);
      const id = user!.id as string;
      await ask(`insert into login.account ("userId", "accountId", "providerId", password) values ($1::uuid, $1::text, 'credential', $2)`, [id, hash]);
      await ask("insert into public.profiles (id, full_name, role, username, phone, must_choose_password) values ($1, $2, $3, $4, $5, $6)", [id, p.fullName, p.role, p.username, p.phone, p.role !== "admin"]);
      return id;
    });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new Error("username_taken");
    throw e;
  }
}

/** The person's own choice. The current password must be right, unless the admin just made it for them. */
export async function choosePassword(person: string, current: string | null, password: string, keepSession: Headers): Promise<"done" | "wrong" | "too_short"> {
  if (password.length < 8) return "too_short";
  const [p] = await owner("select a.password as hash, p.must_choose_password as must, p.username from login.account a join public.profiles p on p.id = a.\"userId\" where a.\"userId\" = $1 and a.\"providerId\" = 'credential'", [person]);
  if (!p) return "wrong";
  if (!p.must) {
    if (await tooMany(p.username, null)) return "wrong";
    const right = current !== null && (p.hash.startsWith("$2") ? await bcrypt.compare(current, p.hash) : await verifyPassword({ hash: p.hash, password: current }));
    if (!right) {
      await owner("insert into login.wrong_tries (username) values ($1)", [p.username]);
      return "wrong";
    }
  }
  const hash = await hashPassword(password);
  const session = await auth.api.getSession({ headers: keepSession });
  await together(async (ask) => {
    await ask(`update login.account set password = $2, "updatedAt" = now() where "userId" = $1 and "providerId" = 'credential'`, [person, hash]);
    await ask("update public.profiles set must_choose_password = false where id = $1", [person]);
    // Every other phone and browser of this person is logged out.
    await ask('delete from login.session where "userId" = $1 and id <> $2', [person, session!.session.id]);
  });
  return "done";
}

/** The old password stops working, and every phone of this person is logged out. */
export async function setPassword(person: string, password: string, mustChoose = false): Promise<void> {
  const hash = await hashPassword(password);
  await together(async (ask) => {
    const changed = await ask(`update login.account set password = $2, "updatedAt" = now() where "userId" = $1 and "providerId" = 'credential' returning id`, [person, hash]);
    if (changed.length === 0) throw new Error("not_found");
    await ask("update public.profiles set must_choose_password = $2 where id = $1", [person, mustChoose]);
    await ask("delete from public.push_tokens where profile_id = $1", [person]); // logged out phones get no messages
    await ask('delete from login.session where "userId" = $1', [person]);
  });
}
