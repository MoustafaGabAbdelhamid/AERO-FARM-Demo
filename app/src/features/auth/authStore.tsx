// Who is logged in. The session lives in Supabase (kept on the phone); the profile says
// the person's name and role. Logging in = the username and password the admin gave you.
import type { Session } from "@supabase/supabase-js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { forgetPushToken, registerForPush } from "@/lib/push";
import { nameFixesRepo } from "@/lib/nameFixesRepo";
import { supabase } from "@/lib/supabase";

export type Role = "admin" | "moderator" | "farm_owner" | "inspector";
export type Profile = {
  id: string;
  full_name: string;
  username: string;
  role: Role;
  language: "en" | "ar";
  is_active: boolean;
};

// Behind the scenes each username is a login e-mail that can never receive mail.
export const loginEmail = (username: string) => `${username.trim().toLowerCase()}@people.aerofarm.invalid`;

// The error words the login screen knows how to explain.
export type LoginError = "bad_login" | "too_many_tries" | "inactive" | "offline" | "server_error";

type Auth = {
  ready: boolean; // false until we know whether a session is saved on this phone
  session: Session | null;
  profile: Profile | null;
  profileFailed: boolean; // logged in, but the cloud did not say who this is
  retryProfile: () => void;
  signIn: (username: string, password: string) => Promise<LoginError | null>;
  signOut: () => Promise<void>;
};

async function loadProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, username, role, language, is_active") // listed: some columns are hidden from the app
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  return data as Profile | null;
}

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const person = useRef<string | null>(null); // whose data is loaded now

  useEffect(() => {
    const show = (s: Session | null) => {
      const id = s?.user.id ?? null;
      // A different person (or nobody) after someone: forget everything loaded for the old one.
      // Done before the new person's screens start loading, never while they load.
      if (person.current && person.current !== id) queryClient.clear();
      person.current = id;
      setSession(s);
    };
    supabase.auth
      .getSession()
      .then(({ data }) => show(data.session))
      .catch(() => show(null))
      .finally(() => setReady(true));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => show(s));
    return () => data.subscription.unsubscribe();
  }, [queryClient]);

  const userId = session?.user.id;
  const {
    data: profile,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["profile", userId],
    enabled: !!userId,
    retry: 2,
    queryFn: () => loadProfile(userId!),
  });

  // The admin's English spellings of names, used when the app is in English.
  useQuery({ queryKey: ["nameFixes", userId], enabled: !!userId, queryFn: nameFixesRepo.load });

  // Farm owners get push alerts on this phone.
  const role = profile?.role;
  useEffect(() => {
    if (role === "farm_owner") void registerForPush();
  }, [role]);

  const signIn = async (username: string, password: string): Promise<LoginError | null> => {
    const { data, error } = await supabase.auth.signInWithPassword({ email: loginEmail(username), password });
    if (error) {
      if (error.status === 400) return "bad_login";
      if (error.status === 429) return "too_many_tries";
      if (!error.status || error.name === "AuthRetryableFetchError") return "offline";
      return "server_error";
    }
    // A person the admin turned off can't use the app.
    let me: Profile | null;
    try {
      me = await queryClient.fetchQuery({ queryKey: ["profile", data.user.id], queryFn: () => loadProfile(data.user.id), retry: 2 });
    } catch {
      return null; // logged in; the home screen says the connection failed and offers to try again
    }
    if (!me?.is_active) {
      await supabase.auth.signOut();
      return "inactive";
    }
    return null;
  };

  const signOut = async () => {
    await forgetPushToken().catch(() => {});
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider
      value={{
        ready,
        session,
        profile: profile ?? null,
        profileFailed: isError && !profile,
        retryProfile: () => void refetch(),
        signIn,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth must be used inside AuthProvider");
  return auth;
}
