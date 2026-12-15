import assert from "node:assert/strict";
import test from "node:test";
import { localAccess } from "./local-access.ts";

test("local access requires both development mode and an explicit opt-in", () => {
  assert.equal(localAccess("development", "all"), true);
  for (const mode of [undefined, "production", "test", "staging"]) {
    assert.equal(localAccess(mode, "all"), false);
  }
  for (const setting of [undefined, "", "true", "ALL"]) {
    assert.equal(localAccess("development", setting), false);
  }
});
