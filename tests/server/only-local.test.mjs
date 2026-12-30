import assert from "node:assert/strict";
import { test } from "node:test";

import { onlyLocal } from "../lib/address.mjs";

test("the tests refuse every address that isn't this computer", () => {
  for (const address of ["https://example.supabase.co", "http://192.168.1.20:55321", "http://127.0.0.1.example.com", "file:///etc"])
    assert.throws(() => onlyLocal(address), /refuse/, address);
  assert.equal(onlyLocal("http://127.0.0.1:55321"), "http://127.0.0.1:55321");
});
