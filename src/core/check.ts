/**
 * `scholarnet check`: a spell-checker for BibTeX. Lists entries that break the
 * recommended format, each with a concrete fix. Nothing here invents data:
 * values only ever come from the user (see insertFields).
 */
import type { BibEntry, BibParseResult } from "./bibtex.js";
import { buildGraph, type BuildOptions } from "./build.js";
import { latexToUnicode } from "./latex.js";
import { givenTokens, parseName, splitNames } from "./names.js";
import { normalizeDoi, normalizeEntries, findArxivId } from "./normalize.js";
import { looksLikeEvent } from "./venues.js";

export type Severity = "error" | "warning" | "tip";

export interface CheckIssue {
  severity: Severity;
  rule: string;
  /** Citation key as written in the file ("" for file-level issues). */
  key: string;
  line?: number;
  message: string;
  fix: string;
  /** A missing field the user can type in (interactive --fix). */
  ask?: { field: string; prompt: string; example: string };
}

export interface CheckResult {
  issues: CheckIssue[];
  entries: number;
  counts: Record<Severity, number>;
}

const rawKey = (k: string) => k.replace(/~\d+$/, "");

/** Check entries against the recommended format. */
export function checkBibtex(parse: BibParseResult, opts: BuildOptions = {}): CheckResult {
  const issues: CheckIssue[] = [];
  for (const e of parse.errors) {
    issues.push({ severity: "error", rule: "parse-error", key: "", line: e.line, message: `could not be read: ${e.message}`, fix: "check for a missing comma, brace or quote near this line; the entry is skipped until then" });
  }
  const { entries, notes } = normalizeEntries(parse.entries);
  const lineOf = new Map(parse.entries.map((e) => [e.key, e.line] as const));
  for (const n of notes) {
    const key = n.refs[n.refs.length - 1] ?? "";
    const fix = n.kind === "duplicate" ? "delete one of the two entries"
      : n.kind === "duplicate-key" ? "give each entry its own citation key"
      : n.kind === "skipped" ? "nothing to do if this is a whole proceedings volume; otherwise use @inproceedings or @article"
      : "use a standard type: @article, @inproceedings, @misc, @phdthesis, @techreport, @book or @incollection";
    issues.push({ severity: "warning", rule: n.kind, key, line: lineOf.get(key), message: n.message, fix });
  }
  for (const e of entries) issues.push(...checkEntry(e));

  // Ambiguous names the graph builder will not merge on its own.
  const built = buildGraph(parse.entries, opts);
  for (const r of built.review) {
    if (!r.kind.startsWith("author-") && !r.kind.startsWith("venue-")) continue;
    issues.push({ severity: "warning", rule: r.kind, key: "", message: r.message, fix: "decide in aliases.yaml (suggestions are in review.md after a build)" });
  }

  issues.sort((a, b) => (a.line ?? 1e9) - (b.line ?? 1e9));
  const counts = { error: 0, warning: 0, tip: 0 } as Record<Severity, number>;
  for (const i of issues) counts[i.severity]++;
  return { issues, entries: parse.entries.length, counts };
}

function checkEntry(e: BibEntry): CheckIssue[] {
  const out: CheckIssue[] = [];
  const f = e.fields;
  const key = rawKey(e.key);
  const add = (i: Omit<CheckIssue, "key" | "line">) => out.push({ ...i, key, line: e.line });
  const has = (name: string) => (f[name] ?? "").trim() !== "";

  if (!has("title")) {
    add({ severity: "error", rule: "no-title", message: "has no title", fix: "add  title = {...}", ask: f.title === undefined ? { field: "title", prompt: "title", example: "Graph Neural Networks for X" } : undefined });
  }

  // Authors
  const people = f.author ?? f.editor;
  if (!people || !people.trim()) {
    add({ severity: "error", rule: "no-authors", message: "has no authors", fix: "add  author = {Last, First and Last, First}", ask: f.author === undefined && f.editor === undefined ? { field: "author", prompt: "authors, as  Last, First and Last, First", example: "Doe, Jane and Smith, John" } : undefined });
  } else {
    const commas = (people.match(/,/g) ?? []).length;
    if (!/\sand\s/i.test(people) && commas >= 2) {
      add({ severity: "error", rule: "author-commas", message: `authors look separated by commas: "${short(people)}"`, fix: "separate people with \" and \", e.g.  author = {Doe, Jane and Smith, John}" });
    } else {
      const names = splitNames(people);
      if (names.some((n) => /^(others|et\.? al\.?)$/i.test(n.trim()))) {
        add({ severity: "tip", rule: "et-al", message: "author list ends in \"and others\", so some coauthors are missing from the graph", fix: "list every author if you can" });
      }
      const initials = names
        .filter((n) => !/^(others|et\.? al\.?)$/i.test(n.trim()) && !/^\{.*\}$/.test(n.trim()))
        .filter((n) => {
          const p = parseName(n);
          const g = givenTokens(latexToUnicode(p.first));
          return g.length > 0 && g.every((t) => t.replace(/\./g, "").length <= 1);
        })
        .map((n) => latexToUnicode(n.trim()));
      if (initials.length) {
        add({ severity: "tip", rule: "author-initials", message: `initials only: ${initials.map((n) => `"${n}"`).join(", ")}`, fix: "write full given names (Doe, Jane) so the same person is recognised across papers" });
      }
    }
  }

  // Year
  if (!has("year")) {
    add({ severity: "error", rule: "no-year", message: "has no year", fix: "add  year = {2024}", ask: f.year === undefined && f.date === undefined ? { field: "year", prompt: "year", example: "2024" } : undefined });
  } else if (!/\b(19|20)\d\d\b/.test(f.year)) {
    add({ severity: "error", rule: "bad-year", message: `year "${f.year}" is not a four-digit year`, fix: "write it as  year = {2024}" });
  }

  // Venue
  if (e.type === "article" && !has("journal")) {
    add({ severity: "warning", rule: "no-venue", message: "is an @article without a journal", fix: "add  journal = {Full Journal Name}", ask: { field: "journal", prompt: "journal", example: "Scientific Reports" } });
  }
  if (e.type === "inproceedings" && !has("booktitle") && ![f.howpublished, f.note, f.organization].some((v) => v && looksLikeEvent(v))) {
    add({ severity: "warning", rule: "no-venue", message: "is an @inproceedings without a booktitle", fix: "add  booktitle = {Full Conference Name (ACRONYM)}", ask: { field: "booktitle", prompt: "conference", example: "International Conference on Complex Networks (COMPLEX NETWORKS)" } });
  }

  // Link
  const doi = f.doi?.trim();
  if (doi && !normalizeDoi(doi)) {
    add({ severity: "warning", rule: "bad-doi", message: `DOI "${short(doi)}" doesn't look like a DOI`, fix: "write only the DOI itself, e.g.  doi = {10.1038/s41598-023-12345-6}" });
  } else if (!doi && !has("url") && !findArxivId(f)) {
    const minor = e.type === "misc" || e.type === "unpublished"; // talks, posters, abstracts often have no link
    add({ severity: minor ? "tip" : "warning", rule: "no-link", message: "has no DOI or URL, so visitors can't open it", fix: "add  doi = {10.xxxx/...}  or  url = {https://...}", ask: { field: "doi", prompt: "DOI or URL", example: "10.1038/s41598-023-12345-6" } });
  }
  return out;
}

const short = (s: string) => (s.length > 60 ? s.slice(0, 57) + "..." : s).replace(/\s+/g, " ");

/** Validate a value typed by the user. Returns the field and cleaned value, or an error. */
export function validateAnswer(field: string, value: string): { field: string; value: string } | { error: string } {
  const v = value.trim();
  if (field === "year") return /^(19|20)\d\d$/.test(v) ? { field, value: v } : { error: "enter a four-digit year, like 2024" };
  if (field === "doi") {
    const d = normalizeDoi(v);
    if (d) return { field: "doi", value: d };
    if (/^https?:\/\/\S+$/.test(v)) return { field: "url", value: v };
    return { error: "enter a DOI (10.xxxx/...) or a URL starting with https://" };
  }
  if (/[{}]/.test(v.replace(/\{[^{}]*\}/g, ""))) return { error: "unbalanced braces" };
  return v ? { field, value: v } : { error: "empty" };
}

/**
 * Insert fields into the original .bib text, right after each entry's key.
 * Everything else in the file is left byte-for-byte unchanged.
 */
export function insertFields(text: string, additions: { key: string; line: number; field: string; value: string }[]): string {
  const lineStarts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") lineStarts.push(i + 1);
  const edits: { at: number; insert: string }[] = [];
  for (const a of additions) {
    const from = lineStarts[Math.max(0, a.line - 1)] ?? 0;
    const re = new RegExp(`[{(]\\s*${a.key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*,`, "g");
    re.lastIndex = from;
    const m = re.exec(text);
    if (!m) throw new Error(`could not find entry "${a.key}" in the file`);
    edits.push({ at: m.index + m[0].length, insert: `\n  ${a.field} = {${a.value}},` });
  }
  edits.sort((x, y) => y.at - x.at);
  let out = text;
  for (const e of edits) out = out.slice(0, e.at) + e.insert + out.slice(e.at);
  return out;
}

/** Plain-text report, like a linter. */
export function renderCheck(r: CheckResult, file: string): string {
  const lines: string[] = [];
  const tag: Record<Severity, string> = { error: "error  ", warning: "warning", tip: "tip    " };
  for (const i of r.issues) {
    const where = i.line ? `${file}:${i.line}` : file;
    lines.push(`${where}  ${tag[i.severity]}  ${i.key ? `${i.key}: ` : ""}${i.message}`);
    lines.push(`    fix: ${i.fix}`);
  }
  const { error, warning, tip } = r.counts;
  if (!r.issues.length) lines.push(`${file}: all ${r.entries} entries follow the recommended format.`);
  else {
    lines.push("", `${error} error${error === 1 ? "" : "s"}, ${warning} warning${warning === 1 ? "" : "s"}, ${tip} tip${tip === 1 ? "" : "s"} in ${r.entries} entries.`);
    const fillable = r.issues.filter((i) => i.ask).length;
    if (fillable) lines.push(`${fillable} missing value${fillable === 1 ? "" : "s"} can be typed in with:  scholarnet check ${file} --fix`);
  }
  return lines.join("\n") + "\n";
}
