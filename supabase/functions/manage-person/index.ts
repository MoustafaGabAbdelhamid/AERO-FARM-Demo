// manage-person: the admin adds a person, makes a new password for someone who forgot it,
// or removes a person.
// Only a logged-in, active ADMIN may call it (from the app).
//
// Body, one of:
//   { action: "create", person: { fullName, role, username, phone? } }  -> new person
//   { action: "reset",  profileId }                                     -> new password
//   { action: "delete", profileId }                                     -> person removed
// Answers: { profileId, username, password } (delete: { deleted: true }). The password is shown ONCE to the admin and
// never stored by us (only the login system keeps its hash).
//
// The app never makes admins: the one admin account is made by hand in the Supabase dashboard,
// and its password can't be reset from the app either.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

const ROLES = ["moderator", "farm_owner", "inspector"];
const USERNAME = /^[a-z0-9][a-z0-9._-]{2,29}$/;
const EMAIL_DOMAIN = "people.aerofarm.invalid";

// Letters and digits that can't be mixed up when read aloud or typed (no i, l, o, 0, 1).
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const PASSWORD_LENGTH = 10; // about 50 bits

function newPassword(): string {
  const out: string[] = [];
  while (out.length < PASSWORD_LENGTH) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      // 31 letters; reject values that would make some letters more likely.
      if (b < 248 && out.length < PASSWORD_LENGTH) out.push(ALPHABET[b % 31]);
    }
  }
  return out.join("");
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const fail = (status: number, error: string) => Response.json({ error }, { status });

const handler = withSupabase({ auth: "user" }, async (req, ctx) => {
  if (req.method !== "POST") return fail(405, "bad_request");
  const admin = ctx.supabaseAdmin;

  const callerId = (ctx.userClaims?.id as string | undefined) ?? null;
  if (!callerId) return fail(401, "not_allowed");
  const { data: caller } = await admin.from("profiles").select("role, is_active").eq("id", callerId).maybeSingle();
  if (!caller || caller.role !== "admin" || !caller.is_active) return fail(403, "not_allowed");

  let body: { action?: unknown; person?: Record<string, unknown>; profileId?: unknown };
  try {
    body = await req.json();
  } catch {
    return fail(400, "bad_request");
  }

  if (body.action === "create" && body.person) {
    const fullName = typeof body.person.fullName === "string" ? body.person.fullName.trim() : "";
    const role = body.person.role;
    const username = typeof body.person.username === "string" ? body.person.username.trim().toLowerCase() : "";
    const phone = typeof body.person.phone === "string" ? body.person.phone.trim() || null : null;
    if (fullName.length < 2 || fullName.length > 80) return fail(400, "bad_name");
    if (typeof role !== "string" || !ROLES.includes(role)) return fail(400, "bad_role");
    if (!USERNAME.test(username)) return fail(400, "bad_username");

    const { data: taken } = await admin.from("profiles").select("id").eq("username", username).maybeSingle();
    if (taken) return fail(409, "username_taken");

    const password = newPassword();
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: `${username}@${EMAIL_DOMAIN}`,
      password,
      email_confirm: true,
    });
    if (createError || !created.user) {
      // The login system refuses an address it already has (a username used before).
      return createError?.status === 422 ? fail(409, "username_taken") : fail(500, "server_error");
    }

    const { error: profileError } = await admin.from("profiles").insert({
      id: created.user.id,
      full_name: fullName,
      role,
      username,
      phone,
    });
    if (profileError) {
      await admin.auth.admin.deleteUser(created.user.id);
      return profileError.code === "23505" ? fail(409, "username_taken") : fail(500, "server_error");
    }
    return Response.json({ profileId: created.user.id, username, password });
  }

  if (body.action === "reset" && typeof body.profileId === "string") {
    const { data: person } = await admin
      .from("profiles").select("id, role, username").eq("id", body.profileId).maybeSingle();
    if (!person) return fail(404, "not_found");
    if (person.role === "admin") return fail(403, "not_allowed");

    const password = newPassword();
    const { error } = await admin.auth.admin.updateUserById(person.id, { password });
    if (error) return fail(500, "server_error");
    // Every phone still logged in with the old password is logged out (within the hour).
    await admin.rpc("end_user_sessions", { p_user: person.id });
    return Response.json({ profileId: person.id, username: person.username, password });
  }

  if (body.action === "delete" && typeof body.profileId === "string") {
    const { data: person } = await admin.from("profiles").select("id, role").eq("id", body.profileId).maybeSingle();
    if (!person) return fail(404, "not_found");
    if (person.role === "admin" || person.id === callerId) return fail(403, "not_allowed");
    // Someone who sent reports has history: keep it, and turn them off instead.
    const { count } = await admin.from("inspections").select("id", { count: "exact", head: true }).eq("inspector_id", person.id);
    if ((count ?? 0) > 0) return fail(409, "has_history");

    await admin.rpc("end_user_sessions", { p_user: person.id });
    // Removing the login removes the profile, its parcels and its alerts with it.
    const { error } = await admin.auth.admin.deleteUser(person.id);
    if (error) return fail(500, "server_error");
    return Response.json({ deleted: true });
  }

  return fail(400, "bad_request");
});

export default {
  fetch: async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
    const res = await handler(req);
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
    return new Response(res.body, { status: res.status, headers });
  },
};
