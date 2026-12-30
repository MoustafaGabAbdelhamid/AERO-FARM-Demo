// The browser keeps the login in a cookie that no script can read, this one included. Here is only who
// it was, so that the app knows at once whether to show the login page.
export type SavedLogin = { id: string; key: string | null };
const NAME = "aerofarm.person";

export async function savedLogin(): Promise<SavedLogin | null> {
  try {
    const id = localStorage.getItem(NAME);
    return id ? { id, key: null } : null;
  } catch {
    return null;
  }
}

export async function keepLogin(login: SavedLogin | null): Promise<void> {
  try {
    if (login) localStorage.setItem(NAME, login.id);
    else localStorage.removeItem(NAME);
  } catch {
    // Private windows may refuse: the person logs in again next time.
  }
}
