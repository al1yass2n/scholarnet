import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBibtex } from "../src/core/bibtex.js";
import { latexToUnicode } from "../src/core/latex.js";

test("parses braced, quoted, numeric and macro values", () => {
  const { entries, errors } = parseBibtex(`
    @string{conf = "Proc. of the Thing"}
    @comment{ignore me {nested}}
    @inproceedings{k1,
      author = {Doe, Jane and Roe, R.},
      title = "A {Nested {Brace}} Title",
      booktitle = conf # " 2020",
      year = 2020,
      month = jun,
    }
    @article(k2, title={Parens}, journal={J})
  `);
  assert.deepEqual(errors, []);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].fields.title, "A {Nested {Brace}} Title");
  assert.equal(entries[0].fields.booktitle, "Proc. of the Thing 2020");
  assert.equal(entries[0].fields.year, "2020");
  assert.equal(entries[0].fields.month, "6");
  assert.equal(entries[1].key, "k2");
});

test("records errors and keeps parsing later entries", () => {
  const { entries, errors } = parseBibtex(`@article{bad, title = {unterminated
@article{good, title={Fine}}`);
  assert.equal(errors.length, 1);
  assert.deepEqual(entries.map((e) => e.key), ["good"]);
});

test("decodes LaTeX accents and symbols", () => {
  assert.equal(latexToUnicode(`M{\\"u}ller`), "Müller");
  assert.equal(latexToUnicode(`Garc{\\'\\i}a`), "García");
  assert.equal(latexToUnicode(`\\v{S}koda \\& {\\o}st -- x`), "Škoda & øst – x");
  assert.equal(latexToUnicode(`Deep {L}earning \\emph{now}`), "Deep Learning now");
});
