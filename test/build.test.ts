import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseBibtex } from "../src/core/bibtex.js";
import { buildGraph } from "../src/core/build.js";
import { parseAliasConfig } from "../src/core/config.js";
import { curate } from "../src/core/curate.js";
import { layoutGraph } from "../src/core/layout.js";
import { normalizeVenue } from "../src/core/venues.js";

const bib = readFileSync(new URL("../examples/sample.bib", import.meta.url), "utf8");
const aliases = parseAliasConfig(readFileSync(new URL("../examples/aliases.yaml", import.meta.url), "utf8"));
const { entries } = parseBibtex(bib);

test("venue normalization strips years, ordinals and 'Proceedings of'", () => {
  assert.equal(normalizeVenue("Proceedings of the 38th International Conference on Machine Learning").name, "International Conference on Machine Learning");
  assert.equal(normalizeVenue("Proceedings of the Thirty-Fifth AAAI Conference on Artificial Intelligence").name, "AAAI Conference on Artificial Intelligence");
  assert.equal(normalizeVenue("Advances in Neural Information Processing Systems 34").name, "Advances in Neural Information Processing Systems");
  assert.equal(normalizeVenue("International Conference on Machine Learning (ICML)").acronym, "ICML");
  assert.equal(normalizeVenue("Proc. NeurIPS 2021").acronym, "NeurIPS");
});

test("without aliases, ambiguous names stay separate and are flagged", () => {
  const { graph, review } = buildGraph(entries);
  const authors = graph.nodes.filter((n) => n.type === "author").map((n) => n.label);
  assert.ok(authors.includes("Jane Doe") && authors.includes("J. Doe") && authors.includes("Jane A. Doe"));
  const kinds = review.map((r) => r.kind);
  assert.ok(kinds.includes("author-initials"));
  assert.ok(kinds.includes("author-diacritics"));
  assert.ok(review.some((r) => r.message.includes("John Smith") && r.message.includes("J. Smith")));
});

test("acronyms stated in the user's own data merge venue variants", () => {
  const { graph } = buildGraph(entries);
  const icml = graph.nodes.find((n) => n.id === "conference:icml");
  assert.ok(icml);
  const papersAtIcml = graph.edges.filter((e) => e.target === "conference:icml").length;
  assert.equal(papersAtIcml, 3);
});

test("aliases merge people and venues, and set self", () => {
  const { graph } = buildGraph(entries, { config: aliases });
  const doe = graph.nodes.filter((n) => n.type === "author" && n.label.includes("Doe"));
  assert.equal(doe.length, 1);
  assert.equal(graph.meta.self, doe[0].id);
  assert.equal(doe[0].attrs.paperCount, 15);
  assert.ok(graph.nodes.some((n) => n.id === "conference:neurips" && n.url === "https://neurips.cc"));
});

test("every edge connects real nodes and nothing is invented", () => {
  const { graph } = buildGraph(entries, { config: aliases });
  const ids = new Set(graph.nodes.map((n) => n.id));
  for (const e of graph.edges) assert.ok(ids.has(e.source) && ids.has(e.target), e.id);
  assert.equal(graph.nodes.filter((n) => n.type === "paper").length, entries.length);
  // Preprints and theses have no venue edge.
  const thesis = graph.nodes.find((n) => n.attrs.bibkey === "doe2019thesis")!;
  assert.ok(!graph.edges.some((e) => e.source === thesis.id && e.type === "published_in"));
  // Links come only from the data.
  for (const n of graph.nodes) if (n.url) assert.match(n.url, /^https:\/\//);
});

test("curated view is an induced subgraph of the full graph", () => {
  const { graph } = buildGraph(entries, { config: aliases });
  const home = curate(graph);
  const fullIds = new Set(graph.nodes.map((n) => n.id));
  const fullEdges = new Set(graph.edges.map((e) => e.id));
  assert.ok(home.nodes.every((n) => fullIds.has(n.id)));
  assert.ok(home.edges.every((e) => fullEdges.has(e.id)));
  const papers = home.nodes.filter((n) => n.type === "paper");
  assert.equal(papers.length, 5);
  assert.ok(papers.every((p) => p.attrs.featured));
  const recent = curate(graph, { mode: "recent", maxPapers: 3 });
  assert.equal(recent.nodes.filter((n) => n.type === "paper").length, 3);
});

test("layout is deterministic", () => {
  const { graph } = buildGraph(entries, { config: aliases, now: new Date(0) });
  assert.deepEqual(layoutGraph(graph), layoutGraph(graph));
});
