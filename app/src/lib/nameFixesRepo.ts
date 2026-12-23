// The admin's English spellings of Arabic names (table name_fixes). See names.ts.
import { guessEnglish, key, nameToEnglish, setNameFixes } from "./names";
import { supabase } from "./supabase";

export const nameFixesRepo = {
  async load() {
    const { data, error } = await supabase.from("name_fixes").select("ar, en");
    if (error) throw error;
    setNameFixes(data ?? []);
    return data ?? [];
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
    if (!en || en === guess) {
      const { error } = await supabase.from("name_fixes").delete().eq("ar", ar);
      if (error) throw error;
    } else {
      const { error } = await supabase.from("name_fixes").upsert({ ar, en, updated_at: new Date().toISOString() });
      if (error) throw error;
    }
    await nameFixesRepo.load();
  },
};
