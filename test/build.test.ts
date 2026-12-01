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

test("real-world venue variants: editions, '&', leading acronyms, @misc howpublished", () => {
  const n = (s: string) => normalizeVenue(s);
  assert.equal(n("Complex Networks \\& Their Applications {{XIII}}").key, n("Complex Networks and Their Applications {{XI}}").key);
  assert.equal(n("CCS 2022, 18th Conference of the Complex Systems Society").acronym, "CCS");
  assert.equal(n("NetMob 2026 Book of Abstracts, pages 73--74").name, "NetMob");
  assert.equal(n("ICML 2021").name, "ICML");
  const { entries: es } = parseBibtex(`
    @inproceedings{a, author={Roe, R.}, title={A}, year=2025,
      booktitle={Proceedings of the Fifth France's International Conference on Complex Systems ({{FRCCS}} 2025)}}
    @misc{b, author={Roe, R.}, title={B}, year=2023, howpublished={3rd France's International Conference on Complex Systems}}
    @misc{c, author={Roe, R.}, title={C}, year=2023, howpublished={Personal website}}
  `);
  const { graph } = buildGraph(es);
  const frccs = graph.edges.filter((e) => e.target === "conference:frccs");
  assert.equal(frccs.length, 2);
  assert.equal(frccs.find((e) => e.source === "paper:b")!.attrs.form, "abstract");
  assert.ok(!graph.edges.some((e) => e.source === "paper:c" && e.type === "published_in"));
  const off = buildGraph(es, { miscVenues: false }).graph;
  assert.equal(off.edges.filter((e) => e.type === "published_in").length, 1);
});

test("messy input from mixed tools builds without failing, and every change is reported", () => {
  const text = readFileSync(new URL("../examples/messy.bib", import.meta.url), "utf8");
  const parsed = parseBibtex(text);
  assert.equal(parsed.errors.length, 1); // the unclosed entry at the end
  const { graph, review } = buildGraph(parsed.entries);
  const kinds = new Set(review.map((r) => r.kind));
  for (const k of ["duplicate", "duplicate-key", "skipped", "unknown-type", "missing-title", "missing-authors"]) {
    assert.ok(kinds.has(k as never), `expected a "${k}" review item`);
  }
  const paper = (key: string) => graph.nodes.find((n) => n.attrs.bibkey === key)!;
  // BibLaTeX fields and a corporate author
  assert.equal(paper("corp2020").attrs.year, 2020);
  assert.ok(graph.nodes.some((n) => n.label === "World Health Organization" && n.attrs.organization));
  assert.ok(graph.edges.some((e) => e.source === paper("corp2020").id && e.target.startsWith("journal:")));
  // The DOI duplicate was dropped
  assert.ok(!graph.nodes.some((n) => n.attrs.bibkey === "corp2020dup"));
  // arXiv-only: a preprint with an arXiv link, no journal node
  assert.equal(paper("arxivonly").attrs.arxiv, "2101.00001");
  assert.equal(paper("arxivonly").url, "https://arxiv.org/abs/2101.00001");
  assert.ok(paper("arxivonly").attrs.etAl);
  assert.ok(!graph.nodes.some((n) => /arxiv/i.test(n.label) && n.type === "journal"));
  // Venue from a note, and an event from a BibLaTeX @presentation
  assert.ok(graph.edges.some((e) => e.source === paper("nobooktitle").id && e.target === "conference:iwt"));
  assert.ok(graph.edges.some((e) => e.source === paper("talk1").id && e.type === "published_in" && e.attrs.form === "abstract"));
  // Whole volumes are skipped; edited books stay, without authors
  assert.ok(!graph.nodes.some((n) => n.attrs.bibkey === "volume"));
  assert.ok(paper("nobody"));
  // Duplicate key kept under a new key; unusual type kept as misc
  assert.equal(paper("arxivonly~2").label, "Same Key Different Work");
  assert.equal(paper("odd").attrs.entryType, "misc");
  // LaTeX accents in both forms resolve to one person
  assert.equal(graph.nodes.filter((n) => n.label === "Jürgen König").length, 1);
  // Nothing dangling
  const ids = new Set(graph.nodes.map((n) => n.id));
  for (const e of graph.edges) assert.ok(ids.has(e.source) && ids.has(e.target));
});

test("profile links are validated, never guessed", async () => {
  const { orcidUrl, scholarUrl, dblpUrl } = await import("../src/core/links.js");
  assert.equal(orcidUrl("0000-0002-1825-0097"), "https://orcid.org/0000-0002-1825-0097");
  assert.equal(orcidUrl("https://orcid.org/0000-0002-1694-233X"), "https://orcid.org/0000-0002-1694-233X");
  assert.equal(orcidUrl("0000-0002-1825-0098"), undefined); // bad check digit
  assert.equal(scholarUrl("https://scholar.google.fr/citations?hl=en&user=AbCdEfGhIjKl"), "https://scholar.google.com/citations?user=AbCdEfGhIjKl");
  assert.equal(scholarUrl("not an id"), undefined);
  assert.equal(dblpUrl("https://dblp.org/pid/123/4567.html"), "https://dblp.org/pid/123/4567");
  const { graph, review } = buildGraph(entries, {
    config: { authors: [{ name: "Doe, Jane", aliases: ["Doe, J."], orcid: "0000-0002-1825-0097", scholar: "bad!" }] },
  });
  const doe = graph.nodes.find((n) => n.label === "Jane Doe")!;
  assert.deepEqual(doe.attrs.links, { orcid: "https://orcid.org/0000-0002-1825-0097" });
  assert.ok(review.some((r) => r.kind === "invalid-link"));
});

test("each paper carries clean BibTeX for copying", () => {
  const { graph } = buildGraph(entries);
  const bib = String(graph.nodes.find((n) => n.attrs.bibkey === "doe2019calibration")!.attrs.bibtex);
  assert.match(bib, /^@inproceedings\{doe2019calibration,/);
  assert.match(bib, /booktitle = \{Proceedings of the International Conference on Machine Learning 2019\}/); // macro expanded
  assert.ok(!/featured/.test(String(graph.nodes.find((n) => n.attrs.bibkey === "muller2019survey")!.attrs.bibtex)));
  assert.ok(!buildGraph(entries, { bibtex: false }).graph.nodes.some((n) => n.attrs.bibtex));
  // Re-parsing the exported BibTeX gives the same entry back.
  const again = parseBibtex(bib).entries[0];
  assert.equal(again.key, "doe2019calibration");
  assert.equal(again.fields.title, "Calibration of Structured Predictors");
});

test("check lists format problems with fixes, and --fix only adds what the user typed", async () => {
  const { checkBibtex, insertFields, validateAnswer } = await import("../src/core/check.js");
  const src = `% my refs
@article{a1,
  author = {Doe, J. and Smith, John},
  title = {One},
  journal = {Nature}
}
@inproceedings{b2, author={Doe, Jane}, title={Two}, year={2021}, doi={10.1/x}}
`;
  const parse = parseBibtex(src);
  const r = checkBibtex(parse);
  const rules = r.issues.map((i) => `${i.key}:${i.rule}`);
  assert.ok(rules.includes("a1:no-year") && rules.includes("a1:no-link") && rules.includes("a1:author-initials"));
  assert.ok(rules.includes("b2:no-venue"));
  assert.ok(!rules.some((x) => x.startsWith("b2:no-link")));
  assert.deepEqual(validateAnswer("year", "21"), { error: "enter a four-digit year, like 2024" });
  assert.deepEqual(validateAnswer("doi", "https://doi.org/10.1000/ABC"), { field: "doi", value: "10.1000/abc" });
  assert.deepEqual(validateAnswer("doi", "https://example.org/p"), { field: "url", value: "https://example.org/p" });
  const out = insertFields(src, [
    { key: "a1", line: 2, field: "year", value: "2020" },
    { key: "b2", line: 7, field: "booktitle", value: "Conf X" },
  ]);
  assert.equal(out.replace("\n  year = {2020},", "").replace("\n  booktitle = {Conf X},", ""), src);
  const after = checkBibtex(parseBibtex(out)).issues.map((i) => `${i.key}:${i.rule}`);
  assert.ok(!after.includes("a1:no-year") && !after.includes("b2:no-venue"));
});

test("timeline layout is opt-in; long records group older years into bands", async () => {
  const { timeBands } = await import("../src/core/layout.js");
  const { graph } = buildGraph(entries, { config: aliases, now: new Date(0) });
  const laid = layoutGraph(graph);
  assert.ok(laid.nodes.every((n) => typeof n.x === "number" && typeof n.tx === "number"));
  assert.equal(laid.meta.axis, undefined); // short record: one column per year
  assert.equal(timeBands([2020, 2021]), null);
  const years = Array.from({ length: 200 }, (_, i) => 2001 + (i % 25));
  const bands = timeBands(years)!;
  assert.deepEqual(bands.map((b) => b.label), ["2001–05", "2006–10", "2011–15", "2016–20", "2021", "2022", "2023", "2024", "2025"]);
  assert.equal(bands.reduce((s, b) => s + b.papers, 0), 200);
});

test("lab graphs: several files, shared papers kept once, members marked", async () => {
  const { buildFromBibtex } = await import("../src/core/pipeline.js");
  const read = (f: string) => ({ name: f, text: readFileSync(new URL(`../examples/lab/${f}`, import.meta.url), "utf8") });
  const r = buildFromBibtex([read("jane.bib"), read("chidi.bib"), read("yui.bib")], {
    config: { members: ["Doe, Jane", "Okafor, Chidi", "Tanaka, Yui"] }, now: new Date(0),
  });
  const papers = r.full.nodes.filter((n) => n.type === "paper");
  assert.equal(papers.length, 6); // 9 entries, 3 of them repeats
  const agents = papers.filter((p) => /tool-using agents/i.test(p.label));
  assert.equal(agents.length, 1);
  assert.equal(agents[0].attrs.doi, "10.0000/example.2024.7"); // the copy with a DOI wins
  assert.equal(r.full.nodes.filter((n) => n.attrs.member === true).length, 3);
  assert.ok(r.review.includes("same title and year"));
});

test("share card is 1200x630 and credits scholarnet", async () => {
  const { renderShareCard } = await import("../src/core/svg.js");
  const { graph } = buildGraph(entries, { config: aliases, now: new Date(0) });
  const svg = renderShareCard(layoutGraph(graph));
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630"'));
  assert.ok(svg.includes("scholarnet"));
  assert.ok(/<svg x="450" y="40"/.test(svg));
});

test("node shapes: initials on the most connected people, outlined informal papers", async () => {
  const { initials, isInformal, shapePath } = await import("../src/core/style.js");
  assert.equal(initials("Sofía García"), "SG");
  assert.equal(initials("Doe, Jane".split(", ").reverse().join(" ")), "JD");
  assert.equal(initials("Plato"), "P");
  assert.equal(initials("—"), "");
  assert.ok(isInformal({ preprint: true }) && isInformal({ form: "abstract" }) && !isInformal({ entryType: "article" }));
  for (const t of ["author", "paper", "conference", "journal", "topic"]) assert.match(shapePath(t, 10), /^M/);
  const { readFileSync } = await import("node:fs");
  const { buildFromBibtex } = await import("../src/core/pipeline.js");
  const { renderSvg } = await import("../src/core/svg.js");
  const { full } = buildFromBibtex([{ name: "sample.bib", text: readFileSync("examples/sample.bib", "utf8") }], { config: { self: "Doe, Jane" } });
  const svg = renderSvg(full);
  assert.match(svg, />JD<\/text>/);
});

test("topics: opt-in, from keywords shared by two or more papers", async () => {
  const { buildFromBibtex } = await import("../src/core/pipeline.js");
  const bib = `@article{a, title={One}, author={Doe, Jane}, journal={J}, year={2020}, keywords={Graphs, featured}}
@article{b, title={Two}, author={Doe, Jane}, journal={J}, year={2021}, keywords={graphs; Optimization}}
@article{c, title={Three}, author={Doe, Jane}, journal={J}, year={2022}, keywords={Optimization}}
@article{d, title={Four}, author={Doe, Jane}, journal={J}, year={2022}, keywords={Lonely}}`;
  const off = buildFromBibtex([{ name: "t.bib", text: bib }]);
  assert.equal(off.full.nodes.filter((n) => n.type === "topic").length, 0, "off by default");
  const on = buildFromBibtex([{ name: "t.bib", text: bib }], { topics: { source: "keywords" } });
  const topics = on.full.nodes.filter((n) => n.type === "topic").map((n) => n.label).sort();
  assert.deepEqual(topics, ["Graphs", "Optimization"], "case-merged, 'featured' and single-paper keywords dropped");
  assert.equal(on.home.nodes.filter((n) => n.type === "topic").length, 0, "homepage graphic has no topics");
});

test("insights: top coauthor, top venue, every year", async () => {
  const { buildFromBibtex } = await import("../src/core/pipeline.js");
  const { insights } = await import("../src/core/stats.js");
  const { full } = buildFromBibtex([{ name: "sample.bib", text: readFileSync("examples/sample.bib", "utf8") }], { config: { self: "Doe, Jane" } });
  const ins = insights(full);
  assert.equal(ins.papers, 15);
  assert.ok(ins.topCollaborators.length >= 1 && ins.topCollaborators.every((c) => c.count === ins.topCollaborators[0].count));
  assert.deepEqual(ins.perYear.map((p) => p[0]), [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024]);
});

test("timeline axis: every year with a paper gets a tick, in order", async () => {
  const { buildFromBibtex } = await import("../src/core/pipeline.js");
  const { axisTicks } = await import("../src/core/layout.js");
  const { full } = buildFromBibtex([{ name: "sample.bib", text: readFileSync("examples/sample.bib", "utf8") }], { config: { self: "Doe, Jane" } });
  const ticks = axisTicks(full);
  const years = [...new Set(full.nodes.filter((n) => n.type === "paper" && typeof n.attrs.year === "number").map((n) => n.attrs.year as number))].sort();
  assert.deepEqual(ticks.map((t) => t.from), years);
  assert.ok(ticks.every((t, i) => i === 0 || t.x > ticks[i - 1].x));
});
