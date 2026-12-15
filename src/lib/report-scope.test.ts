import assert from "node:assert/strict";
import test from "node:test";
import { canAccess } from "./report-scope.ts";
import { PRIMES } from "./reporting.ts";

test("only all-prime sessions can access Sky Core", () => {
  assert.equal(canAccess(null, "sky-core"), false);
  assert.equal(canAccess("all", "sky-core"), true);
  for (const prime of PRIMES) {
    assert.equal(canAccess(prime, "sky-core"), false);
    for (const target of PRIMES) {
      assert.equal(canAccess(prime, target), target === prime);
      assert.equal(canAccess("all", target), true);
    }
  }
});
