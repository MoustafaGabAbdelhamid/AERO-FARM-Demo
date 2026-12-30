// Who is logged in, and that person's name and role. Logging in = the username and password the admin gave.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { api, ApiError, isOffline, whenLoggedOut } from "@/lib/api";
import { keepLogin, savedLogin } from "@/lib/loginKey";
import { forgetPushToken, registerForPush } from "@/lib/push";

export type Role = "admin" | "moderator" | "farm_owner" | "inspector";
export type Profile = {
  id: string;
  full_name: string;
  username: string;
  role: Role;
  language: "en" | "ar";
  is_active: boolean;
};

type Me = { id: string; fullName: string; username: string; role: Role; language: "en" | "ar"; isActive: boolean };
const toProfile = (me: Me | null): Profile | null =>
  me && { id: me.id, full_name: me.fullName, username: me.username, role: me.role, language: me.language, is_active: me.isActive };

// The error words the login screen knows how to explain.
export type LoginError = "bad_login" | "too_many_tries" | "no_profile" | "offline" | "server_error";

type Auth = {
  ready: boolean; // false until we know whether a session is saved on this phone
  session: { id: string } | null;
  profile: Profile | null;
  profileFailed: boolean; // logged in, but the backend did not say who this is
  retryProfile: () => void;
  signIn: (username: string, password: string) => Promise<LoginError | null>;
  signOut: () => Promise<void>;
  lostProfile: boolean; // was logged out because the login has no profile any more
};

const loadProfile = async () => toProfile((await api.get<{ person: Me | null }>("/me")).person);

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<{ id: string } | null>(null);
  const [ready, setReady] = useState(false);
  const person = useRef<string | null>(null); // whose data is loaded now

  const show = useCallback(
    (id: string | null) => {
      // A different person (or nobody) after someone: forget everything loaded for the old one.
      // Done before the new person's screens start loading, never while they load.
      if (person.current && person.current !== id) queryClient.clear();
      person.current = id;
      setSession(id ? { id } : null);
    },
    [queryClient],
  );
  useEffect(() => {
    whenLoggedOut(() => {
      void keepLogin(null);
      show(null);
    });
    savedLogin()
      .then((login) => show(login?.id ?? null))
      .catch(() => show(null))
      .finally(() => setReady(true));
  }, [show]);

  const userId = session?.id;
  const {
    data: profile,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["profile", userId],
    enabled: !!userId,
    retry: 2,
    queryFn: loadProfile,
  });

  // A login whose person is gone: log out, and say why.
  const [lostProfile, setLostProfile] = useState(false);
  useEffect(() => {
    if (!userId || profile !== null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the answer of the backend decides
    setLostProfile(true);
    void api.post("/logout").catch(() => {});
    void keepLogin(null);
    show(null);
  }, [userId, profile, show]);

  // Farm owners get push alerts on this phone.
  const role = profile?.role;
  useEffect(() => {
    if (role === "farm_owner") void registerForPush();
  }, [role]);

  const signIn = async (username: string, password: string): Promise<LoginError | null> => {
    setLostProfile(false);
    let login: { id: string; person: Me | null; key?: string };
    try {
      login = await api.post("/login", { username, password });
    } catch (e) {
      if (isOffline(e)) return "offline";
      const word = (e as ApiError).message;
      return word === "bad_login" || word === "too_many_tries" ? word : "server_error";
    }
    await keepLogin({ id: login.id, key: login.key ?? null });
    if (!login.person) {
      await leave();
      return "no_profile";
    }
    queryClient.setQueryData(["profile", login.id], toProfile(login.person));
    show(login.id);
    return null;
  };

  /** The phone forgets the login at once, also without a connection. */
  const leave = async () => {
    await api.post("/logout").catch(() => {});
    await keepLogin(null);
    show(null);
  };
  const signOut = async () => {
    await forgetPushToken().catch(() => {});
    await leave();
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
        lostProfile,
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
