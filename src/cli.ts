#!/usr/bin/env node
/** scholarnet command line interface. */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createInterface } from "node:readline/promises";
import { buildFromBibtex, combineSources } from "./core/pipeline.js";
import { checkBibtex, insertFields, renderCheck, validateAnswer, type CheckIssue, type CheckResult } from "./core/check.js";
import { parseAliasConfig, type AliasConfig } from "./core/config.js";
import { renderStandaloneHtml } from "./core/html.js";
import { renderSvg } from "./core/svg.js";
import { PALETTES } from "./core/style.js";

const HELP = `scholarnet: turn a BibTeX file into an interactive research network.

Usage
  scholarnet <file.bib> [options]      build the graph
  scholarnet a.bib b.bib c.bib [opts]  lab or group graph from several files
                                      (a paper found in several files is kept once)
  scholarnet check <file.bib> [--fix]  list entries that break the recommended
                                      format, with a fix for each; --fix asks
                                      you for missing values and adds them

Output (in --out, default ./scholarnet-out)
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
      --member <name>     lab graphs: highlight a group member (repeatable)
      --home <mode>       homepage selection: auto | featured | recent (default auto)
      --since <year>      homepage: only papers from this year on
      --max <n>           homepage: at most n papers
      --theme <t>         home.svg theme: light | dark (default light)
      --palette <name>    colours: default | sunset | forest | mono
      --topics <source>   add topic nodes (off by default): keywords | titles
                          keywords: the keywords field; titles: words that recur in titles
      --no-bibtex         don't include each entry's BibTeX (hides "Copy BibTeX")
      --no-misc-venues    don't link @misc entries (talks, posters) to the event in howpublished
      --strict            exit with code 2 if names need a decision or data is
                          missing (check: exit 1 on warnings too, not only errors)
      --no-input          never ask questions, even in a terminal
  -h, --help              show this help
`;

async function main(argv: string[]): Promise<number> {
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
      topics: { type: "string" },
      fix: { type: "boolean" },
      member: { type: "string", multiple: true },
      "no-input": { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help || positionals.length === 0) {
    process.stdout.write(HELP);
    return values.help ? 0 : 1;
  }
  const isCheck = positionals[0] === "check";
  if (isCheck) positionals.shift();
  if (positionals.length === 0) return fail("missing the .bib file");
  const bibPaths = positionals.map((p) => resolve(p));
  for (const p of bibPaths) if (!existsSync(p)) return fail(`File not found: ${p}`);
  const bibPath = bibPaths[0];
  const many = bibPaths.length > 1;
  const readAll = () => combineSources(bibPaths.map((p) => ({ name: basename(p), text: readFileSync(p, "utf8") })));
  const outDir = resolve(values.out ?? "scholarnet-out");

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
  if (values.member?.length) config.members = [...(config.members ?? []), ...values.member];
  const interactive = !values["no-input"] && !!process.stdin.isTTY && !!process.stdout.isTTY;
  const log = (s: string) => process.stdout.write(s + "\n");
  const buildOpts = { config, miscVenues: !values["no-misc-venues"] };

  if (isCheck) {
    let parse = readAll();
    let checked = checkBibtex(parse, buildOpts);
    process.stdout.write(renderCheck(checked, bibPaths.map((p) => basename(p)).join(", ")));
    if (values.fix) {
      if (many) return fail("--fix works on one file at a time");
      if (!interactive) return fail("--fix asks you for values, so it needs a terminal (and no --no-input)");
      if (await fillGaps(bibPath, checked.issues)) {
        parse = readAll();
        checked = checkBibtex(parse, buildOpts);
        log(`Now: ${checked.counts.error} errors, ${checked.counts.warning} warnings, ${checked.counts.tip} tips.`);
      }
    }
    return checked.counts.error || (values.strict && checked.counts.warning) ? 1 : 0;
  }

  const homeMode = (values.home ?? "auto") as "auto" | "featured" | "recent";
  if (!["auto", "featured", "recent"].includes(homeMode)) return fail("--home must be auto, featured or recent");
  const palette = values.palette ?? "default";
  if (!(palette in PALETTES)) return fail(`--palette must be one of: ${Object.keys(PALETTES).join(", ")}`);
  const since = values.since ? Number(values.since) : undefined;
  const max = values.max ? Number(values.max) : undefined;
  if ((since !== undefined && !Number.isInteger(since)) || (max !== undefined && !(max > 0))) {
    return fail("--since and --max must be numbers");
  }

  const topicSource = (values.topics ?? "off") as "keywords" | "titles" | "off";
  if (!["keywords", "titles", "off"].includes(topicSource)) return fail("--topics must be keywords, titles or off");

  // Build
  let checked = checkBibtex(readAll(), buildOpts);
  const gaps = (c: CheckResult) => c.issues.filter((i) => i.severity !== "tip" && !/^(author|venue)-/.test(i.rule));
  const fillable = checked.issues.filter((i) => i.ask);
  if (interactive && fillable.length && !many) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const a = (await rl.question(`${fillable.length} value${fillable.length === 1 ? " is" : "s are"} missing (years, venues, DOIs...). Type them in now? [y/N] `)).trim().toLowerCase();
    rl.close();
    if (a === "y" || a === "yes") {
      if (await fillGaps(bibPath, checked.issues)) checked = checkBibtex(readAll(), buildOpts);
    } else log("Continuing with the gaps; they are listed in review.md.");
  }
  const { parse, result, full, home, review, source } = buildFromBibtex(
    bibPaths.map((p) => ({ name: basename(p), text: readFileSync(p, "utf8") })),
    { config, miscVenues: !values["no-misc-venues"], bibtex: !values["no-bibtex"], home: { mode: homeMode, since, maxPapers: max }, topics: { source: topicSource } },
  );
  if (result.graph.nodes.length === 0) return fail("No usable entries found in the .bib file.");

  mkdirSync(outDir, { recursive: true });
  const write = (name: string, data: string) => writeFileSync(join(outDir, name), data);
  write("graph.json", JSON.stringify(full, null, 2) + "\n");
  write("graph.home.json", JSON.stringify(home, null, 2) + "\n");
  write("home.svg", renderSvg(home, { theme: values.theme === "dark" ? "dark" : "light", palette }));
  write("review.md", review + renderGaps(gaps(checked), source));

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
  log(`Read ${parse.entries.length} entries from ${source}${parse.errors.length ? ` (${parse.errors.length} could not be parsed)` : ""}.`);
  log(`Graph: ${c("paper")} papers, ${c("author")} authors, ${c("conference")} conferences, ${c("journal")} journals, ${full.edges.length} links.`);
  log(`Homepage: ${home.meta.selection}.`);
  const missing = gaps(checked).length;
  if (missing) log(`${missing} gap${missing === 1 ? "" : "s"} in the data (shown as they are, nothing filled in). Run \`scholarnet check ${bibPaths.map((p) => basename(p)).join(" ")}\` for fixes.`);
  log(pending ? `${pending} name${pending === 1 ? "" : "s"} need${pending === 1 ? "s" : ""} review: see ${join(outDir, "review.md")}` : "No ambiguous names.");
  log(`Wrote ${outDir}/`);
  return values.strict && (pending || missing) ? 2 : 0;
}

/** Ask for each missing value; write answers into the .bib (with a .bak copy). */
async function fillGaps(bibPath: string, issues: CheckIssue[]): Promise<boolean> {
  const asks = issues.filter((i) => i.ask && i.line);
  if (!asks.length) { process.stdout.write("Nothing to fill in.\n"); return false; }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  process.stdout.write(`\n${asks.length} missing value${asks.length === 1 ? "" : "s"}. Press Enter to skip one, or type q to stop.\n`);
  const additions: { key: string; line: number; field: string; value: string }[] = [];
  try {
    outer: for (const i of asks) {
      const ask = i.ask!;
      for (let tries = 0; tries < 3; tries++) {
        const answer = (await rl.question(`  ${i.key}: ${ask.prompt} (e.g. ${ask.example}): `)).trim();
        if (answer === "q") break outer;
        if (!answer) break;
        const v = validateAnswer(ask.field, answer);
        if ("error" in v) { process.stdout.write(`    ${v.error}\n`); continue; }
        additions.push({ key: i.key, line: i.line!, ...v });
        break;
      }
    }
  } finally { rl.close(); }
  if (!additions.length) { process.stdout.write("No changes made.\n"); return false; }
  const text = readFileSync(bibPath, "utf8");
  const backup = bibPath + ".bak";
  copyFileSync(bibPath, backup);
  writeFileSync(bibPath, insertFields(text, additions));
  process.stdout.write(`Added ${additions.length} field${additions.length === 1 ? "" : "s"} to ${basename(bibPath)} (previous version saved as ${basename(backup)}).\n`);
  return true;
}

function renderGaps(issues: CheckIssue[], source: string): string {
  if (!issues.length) return "";
  const out = ["", "## Missing or malformed data", "", `Shown as they are; nothing was filled in. Run \`scholarnet check ${source} --fix\` to type in missing values.`, ""];
  for (const i of issues) out.push(`- ${i.line ? `line ${i.line}, ` : ""}${i.key ? `\`${i.key}\` ` : ""}${i.message}. Fix: ${i.fix.replace(/\s{2,}/g, " ")}`);
  return out.join("\n") + "\n";
}

function fail(msg: string): number {
  process.stderr.write(`scholarnet: ${msg}\n`);
  return 1;
}

main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
