// Where this phone keeps its login: in the phone's secure storage, never as plain text.
import * as SecureStore from "expo-secure-store";

const NAME = "aerofarm.login";
export type SavedLogin = { id: string; key: string | null };

let kept: SavedLogin | null | undefined; // undefined = not read yet

export async function savedLogin(): Promise<SavedLogin | null> {
  if (kept === undefined) {
    const text = await SecureStore.getItemAsync(NAME).catch(() => null);
    kept = text ? (JSON.parse(text) as SavedLogin) : null;
  }
  return kept;
}

export async function keepLogin(login: SavedLogin | null): Promise<void> {
  kept = login;
  if (login) await SecureStore.setItemAsync(NAME, JSON.stringify(login));
  else await SecureStore.deleteItemAsync(NAME);
}
