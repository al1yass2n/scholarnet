/**
 * Make BibTeX and BibLaTeX entries consistent before building the graph.
 *
 * Real bibliographies come from many tools (Zotero, Mendeley, Google
 * Scholar, JabRef, hand-written files) and differ in entry types and field
 * names. This step maps them onto one vocabulary, drops what cannot be a
 * publication, and removes exact duplicates. Everything it changes or skips
 * is reported; nothing is silently lost.
 */
import type { BibEntry } from "./bibtex.js";
import { latexToUnicode, stripDiacritics } from "./latex.js";

export interface NormalizeNote {
  kind: "skipped" | "duplicate" | "duplicate-key" | "unknown-type";
  message: string;
  refs: string[];
}

/** Entry types that describe containers or data, not a publication by the authors. */
const SKIP_TYPES = new Set(["proceedings", "mvproceedings", "collection", "mvcollection", "mvbook",
  "set", "xdata", "periodical", "reference", "mvreference", "bookinbook", "suppbook", "suppcollection", "suppperiodical"]);

/** BibLaTeX and tool-specific types mapped onto classic BibTeX types. */
const TYPE_MAP: Record<string, string> = {
  conference: "inproceedings",
  electronic: "misc", online: "misc", www: "misc", webpage: "misc",
  presentation: "misc", talk: "misc", poster: "misc", software: "misc", dataset: "misc",
  artwork: "misc", audio: "misc", video: "misc", image: "misc", movie: "misc", music: "misc",
  report: "techreport", thesis: "phdthesis", patent: "misc", standard: "misc", manual: "misc",
  booklet: "misc", unpublished: "unpublished", preprint: "misc",
};

const KNOWN_TYPES = new Set(["article", "inproceedings", "incollection", "inbook", "book",
  "phdthesis", "mastersthesis", "techreport", "misc", "unpublished"]);

/** BibLaTeX field names mapped onto BibTeX ones (only when the BibTeX field is absent). */
const FIELD_MAP: [string, string][] = [
  ["journaltitle", "journal"],
  ["eventtitle", "booktitle"],
  ["institution", "school"],
  ["urldate", "_urldate"],
];

export function normalizeEntries(entries: BibEntry[]): { entries: BibEntry[]; notes: NormalizeNote[] } {
  const notes: NormalizeNote[] = [];
  const out: BibEntry[] = [];
  const byDoi = new Map<string, string>();
  // Lab graphs: the same paper often appears in several members' files.
  const byTitle = new Map<string, number>(); // title+year -> index in out
  const byKey = new Map<string, number>();

  for (const raw of entries) {
    let type = raw.type;
    if (SKIP_TYPES.has(type)) {
      notes.push({ kind: "skipped", message: `"${raw.key}" (@${type}) describes a whole volume, not a paper, so it was not added.`, refs: [raw.key] });
      continue;
    }
    type = TYPE_MAP[type] ?? type;
    if (!KNOWN_TYPES.has(type)) {
      notes.push({ kind: "unknown-type", message: `"${raw.key}" has an unusual type @${raw.type}; it was treated as @misc.`, refs: [raw.key] });
      type = "misc";
    }
    const fields = { ...raw.fields };
    for (const [from, to] of FIELD_MAP) if (fields[from] && !fields[to]) fields[to] = fields[from];
    if (!fields.year && fields.date) fields.year = fields.date;
    // @inproceedings with eventtitle and a booktitle like "Proceedings of X" keeps booktitle.

    // Duplicate citation keys: keep both, make the second key unique.
    let key = raw.key;
    const seen = byKey.get(key.toLowerCase()) ?? 0;
    if (seen) {
      key = `${raw.key}~${seen + 1}`;
      notes.push({ kind: "duplicate-key", message: `The citation key "${raw.key}" is used more than once; the later entry was kept as "${key}".`, refs: [raw.key] });
    }
    byKey.set(raw.key.toLowerCase(), seen + 1);

    // Same DOI = same work: keep the first entry.
    const doi = normalizeDoi(fields.doi);
    if (doi) {
      const first = byDoi.get(doi);
      if (first) {
        notes.push({ kind: "duplicate", message: `"${raw.key}" has the same DOI as "${first}" (${doi}); only "${first}" was kept.`, refs: [first, raw.key] });
        continue;
      }
      byDoi.set(doi, raw.key);
    }
    const entry: BibEntry = { ...raw, type, key, fields, sourceType: raw.type, rawFields: raw.fields };
    const tk = fields.title && fields.year ? `${titleKey(fields.title)}|${String(fields.year).match(/\d{4}/)?.[0] ?? ""}` : "";
    const firstAt = tk ? byTitle.get(tk) : undefined;
    if (firstAt !== undefined && out[firstAt].source !== raw.source) {
      const first = out[firstAt];
      // Same title and year in two different files: one paper. Keep the entry with a DOI or URL.
      const better = !normalizeDoi(first.fields.doi) && !first.fields.url && (doi || fields.url);
      if (better) out[firstAt] = entry;
      const [kept, dropped] = better ? [entry, first] : [first, entry];
      notes.push({ kind: "duplicate", message: `"${dropped.key}" (${dropped.source}) and "${kept.key}" (${kept.source}) have the same title and year, so they are one paper; "${kept.key}" was kept.`, refs: [kept.key, dropped.key] });
      continue;
    }
    if (tk && firstAt === undefined) byTitle.set(tk, out.length);
    out.push(entry);
  }
  return { entries: out, notes };
}

export function normalizeDoi(s?: string): string | undefined {
  if (!s) return undefined;
  const d = latexToUnicode(s).replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "").trim();
  return /^10\.\d{4,}\/\S+$/.test(d) ? d.toLowerCase() : undefined;
}

/** Find an arXiv identifier anywhere it usually hides. */
export function findArxivId(f: Record<string, string>): string | undefined {
  const prefix = `${f.archiveprefix ?? ""} ${f.eprinttype ?? ""}`;
  if (f.eprint && /arxiv/i.test(prefix)) return f.eprint.trim();
  for (const v of [f.journal, f.howpublished, f.note, f.url, f.eprint, f.number]) {
    if (!v) continue;
    const m = /arxiv(?:\.org\/(?:abs|pdf)\/|[:\s]+(?:abs\/)?)\s*([0-9]{4}\.[0-9]{4,5}(?:v\d+)?|[a-z.-]+\/[0-9]{7})/i.exec(v);
    if (m) return m[1].replace(/\.pdf$/, "");
  }
  return undefined;
}

/** Title key used to spot the same work entered twice. */
export function titleKey(title: string): string {
  return stripDiacritics(latexToUnicode(title).toLowerCase()).replace(/[^a-z0-9]/g, "");
}
