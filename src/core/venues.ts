/** Venue (conference / journal) name normalization. */
import { latexToUnicode, slugify } from "./latex.js";

export interface VenueName {
  /** Cleaned, human-readable name with years, ordinals and "Proceedings of" removed. */
  name: string;
  /** Acronym if the raw string states one, e.g. "(ICML)" or "Proc. NeurIPS 2021". */
  acronym?: string;
  /** Comparison key for the cleaned name. */
  key: string;
}

const ORDINAL_WORDS =
  "first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|thirtieth|fortieth|fiftieth|sixtieth|seventieth|eightieth|ninetieth|hundredth";
const TENS = "twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety";

const PREPRINT = /\b(arxiv|corr|biorxiv|medrxiv|ssrn|preprint|submitted|under review|in press)\b/i;

export function isPreprintVenue(raw: string): boolean {
  return PREPRINT.test(raw);
}

/** Looks like an acronym: ICML, NeurIPS, SIGGRAPH, CHI, EMNLP-IJCNLP, AAAI. */
function looksLikeAcronym(tok: string): boolean {
  return /^[A-Z][A-Za-z&]*[A-Z][A-Za-z&]*(?:[-/][A-Z][A-Za-z&]*)*$/.test(tok) &&
    (tok.match(/[A-Z]/g)?.length ?? 0) >= 2 && tok.length <= 14;
}

export function normalizeVenue(raw: string): VenueName {
  let s = latexToUnicode(raw)
    .replace(/\s*,?\s*\bpp?\.?\s*\d+\s*[–-]+\s*\d+.*$/i, "")
    .replace(/\s*,?\s*\bpages?\s+\d+(\s*[–-]+\s*\d+)?.*$/i, "")
    .replace(/\bbook of abstracts\b/i, " ");
  let acronym: string | undefined;

  // Leading acronym with a year: "CCS 2022, 18th Conference of ...", "NetMob 2026 ..."
  const lead = /^\s*([A-Za-z][\w&-]*)\s+'?(?:(?:19|20)\d{2}|\d{2})\b\s*[,:;-]?/.exec(s);
  if (lead && looksLikeAcronym(lead[1])) {
    acronym = lead[1];
    s = s.slice(lead[0].length);
  }

  // Acronym in parentheses: "... (ICML 2021)", "(NeurIPS '21)"
  const paren = /\(([^()]*)\)/g;
  for (const m of s.matchAll(paren)) {
    const tok = m[1].replace(/\b(19|20)\d{2}\b|'\d{2}|\d+/g, "").trim();
    if (looksLikeAcronym(tok)) acronym ??= tok;
  }
  s = s.replace(paren, " ");

  s = s
    .replace(/\b(19|20)\d{2}\b/g, " ")
    .replace(/'\d{2}\b/g, " ")
    .replace(/\b\d+(st|nd|rd|th)\b/gi, " ")
    .replace(new RegExp(`\\b((${TENS})[- ])?(${ORDINAL_WORDS})\\b`, "gi"), " ")
    .replace(new RegExp(`\\b(${TENS})[- ]?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)\\b`, "gi"), " ")
    .replace(/^\s*(in\s+)?/i, "")
    .replace(/\b(proceedings|proc\.?)(\s+of)?(\s+the)?\b/gi, " ")
    .replace(/\b(annual|vol\.?|volume\s*\d*)\b/gi, " ")
    .replace(/\s+\d+\s*$/g, "")
    // Edition numbers in Roman numerals: "Complex Networks & Their Applications XIII"
    .replace(/(\S\s+)(?=[IVXLC]+\s*$)[IVXLC]+\s*$/, "$1")
    .replace(/\s*[,:;]\s*$/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s,:;.-]+|[\s,:;.-]+$/g, "")
    .replace(/^(the|of)\s+/i, "")
    .trim();

  // "NeurIPS" alone, or "ICML Workshop" -> the leading acronym only if it's the whole name.
  if (!acronym && looksLikeAcronym(s)) acronym = s;

  const name = s || acronym || latexToUnicode(raw);
  return { name, acronym, key: slugify(name.replace(/&/g, " and ")) };
}

/** Does free text (e.g. a @misc howpublished field) name an event such as a conference? */
export function looksLikeEvent(raw: string): boolean {
  const s = latexToUnicode(raw);
  if (isPreprintVenue(s)) return false;
  if (/\b(conference|symposium|workshop|school|meeting|congress|forum|colloquium|summit)\b/i.test(s)) return true;
  const n = normalizeVenue(s);
  return !!n.acronym;
}

/** Token-set Jaccard similarity, for flagging (never merging) similar venues. */
export function venueSimilarity(a: string, b: string): number {
  const stop = new Set(["on", "of", "the", "and", "for", "in", "international", "conference", "journal", "ieee", "acm"]);
  const toks = (s: string) => new Set(s.split("-").filter((t) => t && !stop.has(t)));
  const A = toks(a), B = toks(b);
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}
