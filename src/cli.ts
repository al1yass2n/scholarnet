#!/usr/bin/env node
/** bib2graph command line interface. */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parseBibtex } from "./core/bibtex.js";
import { buildGraph } from "./core/build.js";
import { parseAliasConfig, type AliasConfig } from "./core/config.js";
import { curate } from "./core/curate.js";
import { renderStandaloneHtml } from "./core/html.js";
import { layoutGraph } from "./core/layout.js";
import { renderReview } from "./core/review.js";
import { renderSvg } from "./core/svg.js";
import { PALETTES } from "./core/style.js";

const HELP = `bib2graph: turn a BibTeX file into an interactive research network.

Usage
  bib2graph <file.bib> [options]

Output (in --out, default ./bib2graph-out)
  graph.json         full graph (authors, papers, conferences, journals)
  graph.home.json    curated graph for a homepage
  home.svg           static picture of the curated graph
  index.html         standalone page with the full interactive graph
  research-graph.js  the <research-graph> web component, for embedding
  review.md          names that need your decision, and what was merged

Options
  -o, --out <dir>         output directory
  -a, --aliases <file>    aliases YAML (default: aliases.yaml next to the .bib, if present)
      --self <name>       your name as it appears in the .bib, e.g. "Doe, Jane"
      --title <text>      title shown on the graph
      --home <mode>       homepage selection: auto | featured | recent (default auto)
      --since <year>      homepage: only papers from this year on
      --max <n>           homepage: at most n papers
      --theme <t>         home.svg theme: light | dark
      --palette <name>    colours: default | sunset | forest | mono
      --no-bibtex         don't include each entry's BibTeX (hides "Copy BibTeX") (default light)
      --no-misc-venues    don't link @misc entries (talks, posters) to the event in howpublished
      --strict            exit with code 2 if anything needs review
  -h, --help              show this help
`;

function main(argv: string[]): number {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      out: { type: "string", short: "o" },
      aliases: { type: "string", short: "a" },
      self: { type: "string" },
      title: { type: "string" },
      home: { type: "string" },
      since: { type: "string" },
      max: { type: "string" },
      theme: { type: "string" },
      strict: { type: "boolean" },
      "no-misc-venues": { type: "boolean" },
      "no-bibtex": { type: "boolean" },
      palette: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help || positionals.length === 0) {
    process.stdout.write(HELP);
    return values.help ? 0 : 1;
  }
  const bibPath = resolve(positionals[0]);
  if (!existsSync(bibPath)) return fail(`File not found: ${bibPath}`);
  const outDir = resolve(values.out ?? "bib2graph-out");

  // Aliases
  let config: AliasConfig = {};
  const aliasPath = values.aliases ? resolve(values.aliases) : join(dirname(bibPath), "aliases.yaml");
  if (values.aliases && !existsSync(aliasPath)) return fail(`Aliases file not found: ${aliasPath}`);
  if (existsSync(aliasPath)) {
    try { config = parseAliasConfig(readFileSync(aliasPath, "utf8")); }
    catch (e) { return fail(`${aliasPath}: ${(e as Error).message}`); }
  }
  if (values.self) config.self = values.self;
  if (values.title) config.title = values.title;

  const homeMode = (values.home ?? "auto") as "auto" | "featured" | "recent";
  if (!["auto", "featured", "recent"].includes(homeMode)) return fail("--home must be auto, featured or recent");
  const palette = values.palette ?? "default";
  if (!(palette in PALETTES)) return fail(`--palette must be one of: ${Object.keys(PALETTES).join(", ")}`);
  const since = values.since ? Number(values.since) : undefined;
  const max = values.max ? Number(values.max) : undefined;
  if ((since !== undefined && !Number.isInteger(since)) || (max !== undefined && !(max > 0))) {
    return fail("--since and --max must be numbers");
  }

  // Build
  const parse = parseBibtex(readFileSync(bibPath, "utf8"));
  const source = basename(bibPath);
  const result = buildGraph(parse.entries, { config, source, miscVenues: !values["no-misc-venues"], bibtex: !values["no-bibtex"] });
  if (result.graph.nodes.length === 0) return fail("No usable entries found in the .bib file.");
  const full = layoutGraph(result.graph, { width: 1200, height: 760 });
  const home = layoutGraph(curate(result.graph, { mode: homeMode, since, maxPapers: max }), { width: 1000, height: 560 });

  mkdirSync(outDir, { recursive: true });
  const write = (name: string, data: string) => writeFileSync(join(outDir, name), data);
  write("graph.json", JSON.stringify(full, null, 2) + "\n");
  write("graph.home.json", JSON.stringify(home, null, 2) + "\n");
  write("home.svg", renderSvg(home, { theme: values.theme === "dark" ? "dark" : "light", palette }));
  write("review.md", renderReview(result, parse, source));

  const here = dirname(fileURLToPath(import.meta.url));
  const componentPath = [join(here, "research-graph.js"), join(here, "..", "dist", "research-graph.js")].find(existsSync);
  if (componentPath) {
    copyFileSync(componentPath, join(outDir, "research-graph.js"));
    write("index.html", renderStandaloneHtml(full, readFileSync(componentPath, "utf8"), { palette }));
  } else {
    process.stderr.write("warning: web component bundle not found; run `npm run build`. Skipping index.html.\n");
  }

  // Summary
  const c = (t: string) => full.nodes.filter((n) => n.type === t).length;
  const pending = result.review.filter((r) => r.kind.startsWith("author-") || r.kind.startsWith("venue-")).length;
  const log = (s: string) => process.stdout.write(s + "\n");
  log(`Read ${parse.entries.length} entries from ${source}${parse.errors.length ? ` (${parse.errors.length} could not be parsed)` : ""}.`);
  log(`Graph: ${c("paper")} papers, ${c("author")} authors, ${c("conference")} conferences, ${c("journal")} journals, ${full.edges.length} links.`);
  log(`Homepage: ${home.meta.selection}.`);
  log(pending ? `${pending} name${pending === 1 ? "" : "s"} need${pending === 1 ? "s" : ""} review: see ${join(outDir, "review.md")}` : "No ambiguous names.");
  log(`Wrote ${outDir}/`);
  return values.strict && pending ? 2 : 0;
}

function fail(msg: string): number {
  process.stderr.write(`bib2graph: ${msg}\n`);
  return 1;
}

process.exitCode = main(process.argv.slice(2));
