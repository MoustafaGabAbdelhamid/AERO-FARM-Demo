// The admin's English spellings of Arabic names. See names.ts.
import { guessEnglish, key, nameToEnglish, setNameFixes } from "./names";
import { api } from "./api";
import { lists } from "./lists";

export const nameFixesRepo = {
  async load() {
    const { names } = await lists();
    setNameFixes(names);
    return names;
  },

  /** The English the app shows for this Arabic name now (the admin's fix, or the built-in guess). */
  english(arabic: string) {
    return nameToEnglish(arabic);
  },

  /**
   * Keep the admin's English for an Arabic name. An empty box, or the same as the built-in guess,
   * removes the fix so the guess is used.
   */
  async save(arabic: string, english: string) {
    const ar = key(arabic);
    const en = english.trim();
    if (!ar) return;
    const guess = guessEnglish(arabic);
    await api.put("/admin/names", { ar, en: en && en !== guess ? en : null });
    await nameFixesRepo.load();
  },
};
