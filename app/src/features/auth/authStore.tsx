// Who is logged in, and that person's name and role. Logging in = the username and password the admin gave.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { api, ApiError, isOffline, whenLoggedOut } from "@/lib/api";
import { keepLogin, savedLogin } from "@/lib/loginKey";
import { both } from "@/lib/names";
import { forgetPushToken, registerForPush } from "@/lib/push";
import { drafts } from "@/features/inspector/drafts";
import { DRAFTS, OFFLINE } from "@/lib/offline/mode";
import { flush, outbox } from "@/lib/offline/outbox";
import { safe } from "@/lib/offline/safe";
import { restoreCopy } from "@/lib/offline/savedCopy";
import { useSettings } from "@/lib/settings";

export type Role = "admin" | "moderator" | "farm_owner" | "inspector";
export type Profile = {
  id: string;
  full_name: string;
  username: string;
  role: Role;
  language: "en" | "ar" | null; // null = never chosen
  phone: string | null;
  is_active: boolean;
  must_choose_password: boolean; // the admin made the password: the person chooses their own before anything else
  seen_welcome: boolean;
};

type Me = { id: string; fullName: string; nameEn: string | null; username: string; role: Role; language: "en" | "ar" | null; phone: string | null; isActive: boolean; mustChoosePassword: boolean; seenWelcome: boolean };
const toProfile = (me: Me | null): Profile | null =>
  me && {
    id: me.id,
    full_name: both(me.fullName, me.nameEn),
    username: me.username,
    role: me.role,
    language: me.language,
    phone: me.phone,
    is_active: me.isActive,
    must_choose_password: me.mustChoosePassword,
    seen_welcome: me.seenWelcome,
  };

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
  /** What a person changes about themselves. Throws when it couldn't be saved. */
  changeMe: (what: { language?: "en" | "ar"; phone?: string | null; seenWelcome?: true }) => Promise<void>;
  /** current: null when the admin just made the password. */
  choosePassword: (current: string | null, password: string) => Promise<void>;
  lostProfile: boolean; // was logged out because the login has no profile any more
};

/** Nothing of the person stays on this phone. */
async function forgetAll() {
  outbox.close();
  drafts.close();
  if (OFFLINE || DRAFTS) await safe.clear();
}

const loadProfile = async () => toProfile((await api.get<{ person: Me | null }>("/me")).person);

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { language, setLanguage } = useSettings();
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
      // Something unsent stays on the phone, encrypted: the same person may log in again and send it.
      if (outbox.unsent().length === 0) void forgetAll();
      show(null);
    });
    savedLogin()
      .then(async (login) => {
        // Before the first page: what this phone kept for the person.
        if (login && OFFLINE) {
          await restoreCopy(queryClient);
          await outbox.open(queryClient);
        }
        if (login) await drafts.open();
        show(login?.id ?? null);
      })
      .catch(() => show(null))
      .finally(() => setReady(true));
  }, [show, queryClient]);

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

  // Farm owners and inspectors get messages on this phone, once they said yes (see PushAsk).
  const role = profile?.role;
  useEffect(() => {
    if (role === "farm_owner" || role === "inspector") void registerForPush();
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
    // The language is the person's: a new phone follows it. The first phone tells it.
    if (login.person.language) setLanguage(login.person.language);
    else void api.patch("/me", { language }).catch(() => {});
    // Another person on this phone: nothing of the one before is left. The same one goes on with what waits.
    if (OFFLINE || DRAFTS) {
      if ((await safe.get<string>("person")) !== login.id) await forgetAll();
      await safe.put("person", login.id);
      if (OFFLINE) await outbox.open(queryClient);
      await drafts.open();
    }
    queryClient.setQueryData(["profile", login.id], toProfile(login.person));
    show(login.id);
    if (OFFLINE) void flush();
    return null;
  };

  /** The phone forgets the login at once, also without a connection. */
  const leave = async () => {
    await api.post("/logout").catch(() => {});
    await keepLogin(null);
    await forgetAll();
    show(null);
  };
  const changeMe: Auth["changeMe"] = async (what) => {
    await api.patch("/me", what);
    queryClient.setQueryData<Profile | null>(["profile", userId], (p) =>
      p ? { ...p, ...(what.language ? { language: what.language } : null), ...("phone" in what ? { phone: what.phone ?? null } : null), ...(what.seenWelcome ? { seen_welcome: true } : null) } : p,
    );
  };
  const choosePassword: Auth["choosePassword"] = async (current, password) => {
    await api.post("/me/password", { current, password });
    queryClient.setQueryData<Profile | null>(["profile", userId], (p) => (p ? { ...p, must_choose_password: false } : p));
    // Until now this person could see nothing: load it all.
    if (current === null) await queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "profile" });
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
        changeMe,
        choosePassword,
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
