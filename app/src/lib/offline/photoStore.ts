// Photos that aren't on the server yet. On a phone they are kept encrypted; the website has them only in memory.
import { DRAFTS } from "./mode";
import { safe } from "./safe";

const memory = new Map<string, string>();
export const photoStore = {
  put: async (name: string, base64: string) => {
    memory.set(name, base64);
    if (DRAFTS) await safe.put(name, base64);
  },
  get: async (name: string) => memory.get(name) ?? (DRAFTS ? await safe.get<string>(name) : null),
  remove: async (name: string) => {
    memory.delete(name);
    if (DRAFTS) await safe.remove(name);
  },
};
