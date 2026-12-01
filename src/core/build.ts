/** Turn parsed BibTeX entries into a typed graph plus a review report. */
import { toBibtex, type BibEntry } from "./bibtex.js";
import type { AliasConfig, AuthorAlias, VenueAlias } from "./config.js";
import { latexToUnicode, slugify, stripDiacritics } from "./latex.js";
import {
  displayName, exactKey, givenCompatible, givenTokens, lastKey, levenshtein,
  parseName, personSlug, sortName, splitNames, type PersonName,
} from "./names.js";
import { SCHEMA_VERSION, type Graph, type GraphEdge, type GraphNode } from "./schema.js";
import { splitKeywords } from "./topics.js";
import { isPreprintVenue, looksLikeEvent, normalizeVenue, venueSimilarity } from "./venues.js";
import { findArxivId, normalizeEntries, titleKey } from "./normalize.js";
import { profileLinks } from "./links.js";

export type ReviewKind =
  | "author-initials"
  | "author-diacritics"
  | "author-typo"
  | "venue-similar"
  | "venue-acronym-conflict"
  | "paper-duplicate"
  | "missing-authors"
  | "missing-year"
  | "no-venue"
  | "self-not-found"
  | "parse-error"
  | "skipped"
  | "duplicate"
  | "duplicate-key"
  | "unknown-type"
  | "missing-title"
  | "invalid-link";

export interface ReviewItem {
  kind: ReviewKind;
  message: string;
  /** Node ids or BibTeX keys involved. */
  refs: string[];
  /** YAML to paste into the aliases file to resolve the item, if applicable. */
  suggestion?: string;
}

export interface MergeNote {
  nodeId: string;
  label: string;
  variants: string[];
  reason: string;
}

export interface BuildResult {
  graph: Graph;
  review: ReviewItem[];
  merges: MergeNote[];
}

export interface BuildOptions {
  config?: AliasConfig;
  source?: string;
  now?: Date;
  /**
   * Link @misc entries to the conference named in their `howpublished` field
   * (talks, posters, abstracts). The edge is marked `form: "abstract"`. Default true.
   */
  miscVenues?: boolean;
  /** Include each entry's BibTeX (for the "Copy BibTeX" button). Default true. */
  bibtex?: boolean;
}

const CONFERENCE_TYPES = new Set(["inproceedings"]);
const JOURNAL_TYPES = new Set(["article"]);
/** Types whose free-text fields may name the event a talk or poster was given at. */
const EVENT_TYPES = new Set(["misc", "unpublished"]);

const q = (s: string) => JSON.stringify(s);

export function buildGraph(rawEntries: BibEntry[], opts: BuildOptions = {}): BuildResult {
  const config = opts.config ?? {};
  const review: ReviewItem[] = [];
  const norm = normalizeEntries(rawEntries);
  const entries = norm.entries;
  for (const n of norm.notes) review.push({ kind: n.kind, message: n.message, refs: n.refs });
  const merges: MergeNote[] = [];
  const nodes = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];

  // ---------- Authors: alias index ----------
  const authorAlias = new Map<string, { canon: PersonName; alias: AuthorAlias }>();
  for (const a of config.authors ?? []) {
    const canon = parseName(a.name);
    for (const s of [a.name, ...(a.aliases ?? [])]) {
      authorAlias.set(exactKey(parseName(s)), { canon, alias: a });
    }
  }
  const distinctPairs = new Set<string>();
  const pairKey = (a: string, b: string) => [a, b].sort().join("\u0000");
  for (const a of config.authors ?? []) {
    for (const d of a.distinct ?? []) {
      distinctPairs.add(pairKey(exactKey(parseName(a.name)), exactKey(parseName(d))));
    }
  }

  interface AuthorAcc {
    id: string; canonKey: string; name: PersonName; alias?: AuthorAlias;
    variants: Map<string, number>; papers: Set<string>; years: number[]; corporate?: boolean;
  }
  const authors = new Map<string, AuthorAcc>(); // by canonical key

  // ---------- Venues: alias index + acronym learning ----------
  const venueAlias = new Map<string, VenueAlias>();
  for (const v of config.venues ?? []) {
    for (const s of [v.name, ...(v.aliases ?? []), ...(v.fullName ? [v.fullName] : [])]) {
      const n = normalizeVenue(s);
      venueAlias.set(n.key, v);
      if (n.acronym) venueAlias.set(`acr:${n.acronym.toLowerCase()}`, v);
    }
  }
  const venueRaw = (e: BibEntry): { raw: string; type: "conference" | "journal"; form?: "abstract" } | null => {
    const f = e.fields;
    if (JOURNAL_TYPES.has(e.type) && f.journal) return { raw: f.journal, type: "journal" };
    if (CONFERENCE_TYPES.has(e.type)) {
      const raw = f.booktitle ?? [f.howpublished, f.note, f.organization].find((v) => v && looksLikeEvent(v));
      if (raw) return { raw, type: "conference" };
    }
    if (opts.miscVenues !== false && EVENT_TYPES.has(e.type)) {
      const raw = [f.howpublished, f.booktitle, f.note].find((v) => v && looksLikeEvent(v));
      if (raw) return { raw, type: "conference", form: "abstract" };
    }
    return null;
  };
  // Learn long-name -> acronym from entries that state both, e.g. "International
  // Conference on Machine Learning (ICML)". This only uses the user's own data.
  const learned = new Map<string, Set<string>>();
  for (const e of entries) {
    const v = venueRaw(e);
    if (!v) continue;
    const n = normalizeVenue(v.raw);
    if (n.acronym && n.key !== slugify(n.acronym)) {
      const k = `${v.type}:${n.key}`;
      if (!learned.has(k)) learned.set(k, new Set());
      learned.get(k)!.add(n.acronym);
    }
  }
  for (const [k, acrs] of learned) {
    if (acrs.size > 1) {
      review.push({
        kind: "venue-acronym-conflict",
        message: `The venue name "${k.split(":")[1]}" appears with different acronyms: ${[...acrs].join(", ")}. They were not merged.`,
        refs: [k],
      });
    }
  }

  interface VenueAcc {
    id: string; type: "conference" | "journal"; alias?: VenueAlias; acronym?: string;
    names: Map<string, number>; raws: Set<string>; papers: Set<string>; years: number[]; key: string;
  }
  const venues = new Map<string, VenueAcc>();

  const resolveVenue = (raw: string, type: "conference" | "journal"): VenueAcc => {
    const n = normalizeVenue(raw);
    let acronym = n.acronym;
    const learnedSet = learned.get(`${type}:${n.key}`);
    if (!acronym && learnedSet?.size === 1) acronym = [...learnedSet][0];
    const alias = (acronym && venueAlias.get(`acr:${acronym.toLowerCase()}`)) || venueAlias.get(n.key);
    let key: string;
    let vtype = type;
    if (alias) {
      key = `alias:${slugify(alias.name)}`;
      vtype = alias.type ?? type;
    } else {
      key = acronym ? `acr:${acronym.toLowerCase()}` : n.key;
    }
    const mapKey = `${vtype}|${key}`;
    let acc = venues.get(mapKey);
    if (!acc) {
      const slug = alias ? slugify(alias.name) : acronym ? slugify(acronym) : n.key;
      let vid = `${vtype}:${slug}`;
      while ([...venues.values()].some((v) => v.id === vid)) vid += "-x";
      acc = {
        id: vid, type: vtype, alias, acronym, names: new Map(),
        raws: new Set(), papers: new Set(), years: [], key: mapKey,
      };
      venues.set(mapKey, acc);
    }
    if (!acc.acronym && acronym) acc.acronym = acronym;
    // Record the long name only (not a bare acronym) for fullName.
    if (!n.acronym || slugify(n.name) !== slugify(n.acronym)) {
      acc.names.set(n.name, (acc.names.get(n.name) ?? 0) + 1);
    }
    acc.raws.add(latexToUnicode(raw));
    return acc;
  };

  // ---------- Papers ----------
  const titleIndex = new Map<string, string[]>();
  const usedIds = new Set<string>();

  for (const e of entries) {
    const f = e.fields;
    const title = latexToUnicode(f.title ?? "").replace(/\.$/, "") || e.key;
    if (!f.title) review.push({ kind: "missing-title", message: `"${e.key}" has no title; its citation key is shown instead.`, refs: [e.key] });
    const year = parseYear(f.year ?? f.date);
    let id = `paper:${slugify(e.key) || slugify(title)}`;
    while (usedIds.has(id)) id += "-x";
    usedIds.add(id);

    const doi = cleanDoi(f.doi);
    const url = doi ? `https://doi.org/${doi}` : cleanUrl(f.url);
    const featured = isTruthy(f.featured) ||
      (f.keywords ?? "").split(/[,;]/).some((k) => k.trim().toLowerCase() === "featured");

    const attrs: Record<string, unknown> = { bibkey: e.key, entryType: e.type };
    if (year) attrs.year = year;
    if (doi) attrs.doi = doi;
    if (featured) attrs.featured = true;
    const keywords = f.keywords ? splitKeywords(latexToUnicode(f.keywords)) : [];
    if (keywords.length) attrs.keywords = keywords;
    if (f.url && cleanUrl(f.url) !== url) attrs.pageUrl = cleanUrl(f.url);
    if (opts.bibtex !== false) attrs.bibtex = toBibtex(e);
    const arxiv = findArxivId(f);
    if (arxiv) attrs.arxiv = arxiv;
    for (const k of ["publisher", "pages", "volume", "number", "series"] as const) {
      if (f[k]) attrs[k] = latexToUnicode(f[k]);
    }
    const node: GraphNode = { id, type: "paper", label: title, attrs };
    if (url) node.url = url;
    else if (attrs.arxiv) node.url = `https://arxiv.org/abs/${attrs.arxiv}`;
    nodes.set(id, node);

    const tk = f.title ? titleKey(f.title) : "";
    if (tk) titleIndex.set(tk, [...(titleIndex.get(tk) ?? []), e.key]);
    if (!year) review.push({ kind: "missing-year", message: `"${e.key}" has no year.`, refs: [e.key] });

    // Authors
    const rawAuthors = f.author ? splitNames(f.author) : [];
    if (rawAuthors.length === 0) {
      review.push({
        kind: "missing-authors",
        message: `"${e.key}" has no author field${f.editor ? " (it lists editors, who are not shown as authors)" : ""}; the paper is shown without authors.`,
        refs: [e.key],
      });
    }
    let position = 0;
    for (const raw of rawAuthors) {
      if (/^(others|et\.? al\.?)$/i.test(raw.trim())) { attrs.etAl = true; continue; }
      position++;
      const corporate = /^\{.*\}$/s.test(raw.trim()) && isWholeGroup(raw.trim());
      const pn = corporate ? { first: "", von: "", last: latexToUnicode(raw.trim()), jr: "" } : parseName(raw);
      const k = exactKey(pn);
      const hit = authorAlias.get(k);
      const canonKey = hit ? exactKey(hit.canon) : k;
      let acc = authors.get(canonKey);
      if (!acc) {
        const base = hit ? hit.canon : pn;
        let aid = `author:${personSlug(base)}`;
        while ([...authors.values()].some((a) => a.id === aid)) aid += "-x";
        acc = { id: aid, canonKey, name: base, alias: hit?.alias, variants: new Map(), papers: new Set(), years: [], corporate };
        authors.set(canonKey, acc);
      }
      const variant = displayName(pn);
      acc.variants.set(variant, (acc.variants.get(variant) ?? 0) + 1);
      if (acc.papers.has(id)) continue; // same person listed twice on one paper
      acc.papers.add(id);
      if (year) acc.years.push(year);
      edges.push({ id: `${acc.id}->${id}`, source: acc.id, target: id, type: "authored", attrs: { position } });
    }
    attrs.authorCount = position;

    // Venue
    const v = venueRaw(e);
    if (v && !isPreprintVenue(v.raw) && !(v.type === "journal" && arxiv && /arxiv|corr/i.test(v.raw))) {
      const acc = resolveVenue(v.raw, v.type);
      acc.papers.add(id);
      if (year) acc.years.push(year);
      const eattrs: Record<string, unknown> = year ? { year } : {};
      if (v.form) { eattrs.form = v.form; attrs.form = v.form; }
      edges.push({ id: `${id}->${acc.id}`, source: id, target: acc.id, type: "published_in", attrs: eattrs });
    } else {
      const raw = v?.raw ?? f.journal ?? f.booktitle ?? f.howpublished ?? f.publisher ?? f.school ?? "";
      if (arxiv || (v && isPreprintVenue(v.raw))) attrs.preprint = true;
      review.push({
        kind: "no-venue",
        message: `"${e.key}" (@${e.type}) is not linked to a conference or journal${raw ? ` (source: "${latexToUnicode(raw)}")` : ""}.`,
        refs: [e.key],
      });
    }
  }

  // ---------- Materialize author nodes ----------
  for (const a of authors.values()) {
    // Label: the alias's canonical name, else the most common spelling.
    const label = a.alias
      ? displayName(a.name)
      : [...a.variants.entries()].sort((x, y) => y[1] - x[1] || y[0].length - x[0].length)[0][0];
    const attrs: Record<string, unknown> = {
      sortName: sortName(a.name),
      paperCount: a.papers.size,
    };
    if (a.years.length) { attrs.firstYear = Math.min(...a.years); attrs.lastYear = Math.max(...a.years); }
    if (a.variants.size > 1) attrs.variants = [...a.variants.keys()];
    if (a.corporate) attrs.organization = true;
    if (a.alias) {
      const { links, invalid } = profileLinks(a.alias);
      if (Object.keys(links).length) attrs.links = links;
      for (const bad of invalid) {
        review.push({ kind: "invalid-link", message: `The ${bad.split(":")[0]} id for "${a.alias.name}" doesn't look valid (${bad.split(": ").slice(1).join(": ")}), so no link is shown.`, refs: [a.id] });
      }
    }
    const node: GraphNode = { id: a.id, type: "author", label, attrs };
    if (a.alias?.url) node.url = a.alias.url;
    nodes.set(a.id, node);
    if (a.variants.size > 1) {
      merges.push({ nodeId: a.id, label, variants: [...a.variants.keys()], reason: a.alias ? "aliases file" : "same name, different formatting" });
    }
  }

  // ---------- Materialize venue nodes ----------
  for (const v of venues.values()) {
    const common = [...v.names.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
    const fullName = v.alias?.fullName ?? common;
    const label = v.alias?.name ?? v.acronym ?? common ?? [...v.raws][0];
    const attrs: Record<string, unknown> = { paperCount: v.papers.size };
    if (fullName && fullName !== label) attrs.fullName = fullName;
    if (v.acronym) attrs.acronym = v.acronym;
    if (v.years.length) { attrs.firstYear = Math.min(...v.years); attrs.lastYear = Math.max(...v.years); }
    const variants = [...new Set([...v.raws])];
    if (variants.length > 1) attrs.variants = variants;
    const node: GraphNode = { id: v.id, type: v.type, label, attrs };
    if (v.alias?.url) node.url = v.alias.url;
    nodes.set(v.id, node);
    if (variants.length > 1) {
      merges.push({
        nodeId: v.id, label, variants,
        reason: v.alias ? "aliases file" : v.acronym ? `same acronym (${v.acronym})` : "same name after removing years and ordinals",
      });
    }
  }

  // ---------- Review: ambiguous authors ----------
  const list = [...authors.values()];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const A = list[i], B = list[j];
      if (A.corporate || B.corporate) continue;
      if (distinctPairs.has(pairKey(A.canonKey, B.canonKey))) continue;
      const la = lastKey(A.name), lb = lastKey(B.name);
      const ga = givenTokens(A.name.first), gb = givenTokens(B.name.first);
      let kind: ReviewKind | null = null;
      if (stripDiacritics(A.canonKey) === stripDiacritics(B.canonKey)) kind = "author-diacritics";
      else if (la === lb && givenCompatible(ga, gb)) kind = "author-initials";
      else if (
        la.length >= 5 && levenshtein(la, lb) === 1 && ga[0] && gb[0] && ga[0][0] === gb[0][0] && givenCompatible(ga, gb)
      ) kind = "author-typo";
      if (!kind) continue;
      const na = nodes.get(A.id)!.label, nb = nodes.get(B.id)!.label;
      const why = {
        "author-diacritics": "differ only in accents",
        "author-initials": "could be the same person with abbreviated given names",
        "author-typo": "have last names one letter apart (possible typo)",
      }[kind as "author-initials"];
      // Suggest the more frequent (then more complete) name as canonical.
      const [keep, other] =
        A.papers.size > B.papers.size || (A.papers.size === B.papers.size && A.name.first.length >= B.name.first.length)
          ? [A, B] : [B, A];
      review.push({
        kind,
        message: `"${na}" (${A.papers.size} paper${A.papers.size === 1 ? "" : "s"}) and "${nb}" (${B.papers.size}) ${why}. Kept as separate people.`,
        refs: [A.id, B.id],
        suggestion:
          `# Same person:\n  - name: ${q(sortName(keep.name))}\n    aliases: [${q(sortName(other.name))}]\n` +
          `# Different people:\n  - name: ${q(sortName(keep.name))}\n    distinct: [${q(sortName(other.name))}]`,
      });
    }
  }

  // ---------- Review: similar venues ----------
  const vlist = [...venues.values()];
  const venueDistinct = new Set<string>();
  for (const v of config.venues ?? []) for (const d of v.distinct ?? []) venueDistinct.add(pairKey(slugify(v.name), slugify(d)));
  for (let i = 0; i < vlist.length; i++) {
    for (let j = i + 1; j < vlist.length; j++) {
      const A = vlist[i], B = vlist[j];
      if (A.type !== B.type) continue;
      const na = nodes.get(A.id)!, nb = nodes.get(B.id)!;
      if (venueDistinct.has(pairKey(slugify(na.label), slugify(nb.label)))) continue;
      const fa = slugify(String(na.attrs.fullName ?? na.label)), fb = slugify(String(nb.attrs.fullName ?? nb.label));
      if (venueSimilarity(fa, fb) < 0.75) continue;
      review.push({
        kind: "venue-similar",
        message: `${A.type === "journal" ? "Journals" : "Conferences"} "${na.label}" and "${nb.label}" have very similar names. Kept separate.`,
        refs: [A.id, B.id],
        suggestion:
          `# Same venue:\n  - name: ${q(na.label)}\n    type: ${A.type}\n    aliases: [${q(String(nb.attrs.fullName ?? nb.label))}]\n` +
          `# Different venues:\n  - name: ${q(na.label)}\n    distinct: [${q(nb.label)}]`,
      });
    }
  }

  // ---------- Review: duplicate papers ----------
  for (const keys of titleIndex.values()) {
    if (keys.length > 1) {
      review.push({
        kind: "paper-duplicate",
        message: `Entries ${keys.map((k) => `"${k}"`).join(", ")} have the same title (for example a preprint and the published version). Both are kept.`,
        refs: keys,
      });
    }
  }

  // ---------- Self and group members ----------
  const findPerson = (name: string) => {
    const k = exactKey(parseName(name));
    const hit = authorAlias.get(k);
    return authors.get(hit ? exactKey(hit.canon) : k);
  };
  let self: string | undefined;
  if (config.self) {
    const acc = findPerson(config.self);
    if (acc) { self = acc.id; nodes.get(acc.id)!.attrs.self = true; }
    else review.push({ kind: "self-not-found", message: `"self: ${config.self}" does not match any author in the file.`, refs: [] });
  }
  for (const m of config.members ?? []) {
    const acc = findPerson(m);
    if (acc) nodes.get(acc.id)!.attrs.member = true;
    else review.push({ kind: "self-not-found", message: `The member "${m}" does not match any author in the files.`, refs: [] });
  }

  const graph: Graph = {
    schema: SCHEMA_VERSION,
    meta: {
      ...(config.title ? { title: config.title } : {}),
      ...(self ? { self } : {}),
      generatedAt: (opts.now ?? new Date()).toISOString(),
      view: "full",
      ...(opts.source ? { source: opts.source } : {}),
    },
    nodes: sortNodes([...nodes.values()]),
    edges,
  };
  return { graph, review, merges };
}

const TYPE_ORDER = ["author", "paper", "conference", "journal"];
function sortNodes(ns: GraphNode[]): GraphNode[] {
  return ns.sort((a, b) =>
    (TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type)) || a.id.localeCompare(b.id));
}

/** True when the braces at the start and end enclose the whole string: "{ACME Corp}" but not "{A} and {B}". */
function isWholeGroup(s: string): boolean {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "{") depth++;
    else if (s[i] === "}") { depth--; if (depth === 0 && i < s.length - 1) return false; }
  }
  return true;
}

function parseYear(s?: string): number | undefined {
  const m = s && /\b(1[5-9]\d{2}|2\d{3})\b/.exec(s);
  return m ? Number(m[1]) : undefined;
}
function cleanDoi(s?: string): string | undefined {
  if (!s) return undefined;
  const d = latexToUnicode(s).replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "").trim();
  return /^10\.\d{4,}\/\S+$/.test(d) ? d : undefined;
}
function cleanUrl(s?: string): string | undefined {
  if (!s) return undefined;
  const u = s.replace(/\\url\{|\}/g, "").replace(/\\([_%&#])/g, "$1").trim();
  return /^https?:\/\//i.test(u) ? u : undefined;
}
function isTruthy(s?: string): boolean {
  return !!s && /^(true|yes|1)$/i.test(s.replace(/[{}]/g, "").trim());
}
