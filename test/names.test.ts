import assert from "node:assert/strict";
import { test } from "node:test";
import { exactKey, givenCompatible, givenTokens, parseName, splitNames } from "../src/core/names.js";

test("splits author lists only on top-level 'and'", () => {
  assert.deepEqual(splitNames("Doe, Jane and {Barnes and Noble} and R. Roe"), ["Doe, Jane", "{Barnes and Noble}", "R. Roe"]);
});

test("parses the three BibTeX name forms", () => {
  assert.deepEqual(parseName("Jane Doe"), { first: "Jane", von: "", last: "Doe", jr: "" });
  assert.deepEqual(parseName("Doe, Jane A."), { first: "Jane A.", von: "", last: "Doe", jr: "" });
  assert.deepEqual(parseName("Ludwig van Beethoven"), { first: "Ludwig", von: "van", last: "Beethoven", jr: "" });
  assert.deepEqual(parseName("King, Jr, Martin Luther"), { first: "Martin Luther", von: "", last: "King", jr: "Jr" });
  assert.equal(parseName(`M{\\"u}ller, Lena`).last, "Müller");
});

test("exact keys ignore order, case, periods and LaTeX", () => {
  const k = exactKey(parseName("Jane A. Doe"));
  assert.equal(exactKey(parseName("Doe, Jane A")), k);
  assert.equal(exactKey(parseName("doe, jane a.")), k);
  assert.notEqual(exactKey(parseName("Doe, J. A.")), k);
});

test("given-name compatibility", () => {
  const c = (a: string, b: string) => givenCompatible(givenTokens(a), givenTokens(b));
  assert.ok(c("J.", "Jane"));
  assert.ok(c("Jane", "Jane A."));
  assert.ok(c("J.-P.", "Jean Pierre"));
  assert.ok(!c("Jane", "John"));
  assert.ok(!c("J. A.", "Jane B."));
});
