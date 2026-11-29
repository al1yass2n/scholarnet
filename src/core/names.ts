/** BibTeX person-name parsing and comparison. */
import { latexToUnicode, stripDiacritics, slugify } from "./latex.js";

export interface PersonName {
  first: string;
  von: string;
  last: string;
  jr: string;
}

/** Split a BibTeX names list on top-level " and ". */
export function splitNames(field: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  const s = field.replace(/\s+/g, " ");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "{") depth++;
    if (c === "}") depth--;
    if (depth === 0 && /^ and /i.test(s.slice(i, i + 5))) {
      out.push(cur.trim());
      cur = "";
      i += 4;
      continue;
    }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}

/** Split on a delimiter at brace depth 0. */
function splitTop(s: string, delim: RegExp): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = "";
  for (const c of s) {
    if (c === "{") depth++;
    if (c === "}") depth--;
    if (depth === 0 && delim.test(c)) {
      parts.push(cur);
      cur = "";
      continue;
    }
    cur += c;
  }
  parts.push(cur);
  return parts.map((p) => p.trim());
}

/** A word is "von" if its first letter (outside braces) is lower case. */
function isVon(word: string): boolean {
  if (word.startsWith("{")) {
    // {\'e}tienne style: look at first letter after special char
    const m = /^\{\\[^a-zA-Z]*([a-zA-Z])/.exec(word);
    return m ? m[1] === m[1].toLowerCase() && m[1] !== m[1].toUpperCase() : false;
  }
  const m = /[a-zA-Z]/.exec(word.replace(/\\[a-zA-Z]+/g, ""));
  return !!m && m[0] === m[0].toLowerCase();
}

export function parseName(raw: string): PersonName {
  const commas = splitTop(raw, /,/);
  const dec = (s: string) => latexToUnicode(s);
  let first = "", von = "", last = "", jr = "";
  const splitVonLast = (s: string) => {
    const words = splitTop(s, /\s/).filter(Boolean);
    let k = 0;
    const vonWords: string[] = [];
    while (k < words.length - 1 && isVon(words[k])) vonWords.push(words[k++]);
    return { von: vonWords.join(" "), last: words.slice(k).join(" ") };
  };
  if (commas.length >= 2) {
    const vl = splitVonLast(commas[0]);
    von = vl.von; last = vl.last;
    if (commas.length >= 3) { jr = commas[1]; first = commas.slice(2).join(" "); }
    else first = commas[1];
  } else {
    const words = splitTop(raw, /\s/).filter(Boolean);
    if (words.length === 1) last = words[0];
    else {
      // First words up to the first lower-case word are given names.
      let k = 0;
      while (k < words.length - 1 && !isVon(words[k])) k++;
      if (k === words.length - 1) {
        first = words.slice(0, -1).join(" ");
        last = words[words.length - 1];
      } else {
        first = words.slice(0, k).join(" ");
        let j = k;
        while (j < words.length - 1 && isVon(words[j])) j++;
        von = words.slice(k, j).join(" ");
        last = words.slice(j).join(" ");
      }
    }
  }
  return { first: dec(first), von: dec(von), last: dec(last), jr: dec(jr) };
}

export function displayName(n: PersonName): string {
  return [n.first, n.von, n.last].filter(Boolean).join(" ") + (n.jr ? `, ${n.jr}` : "");
}

/** "Smith, John A." style, used in alias files and the review report. */
export function sortName(n: PersonName): string {
  const lastPart = [n.von, n.last].filter(Boolean).join(" ");
  return [lastPart, n.jr, n.first].filter(Boolean).join(", ");
}

/** Given-name tokens: "J.-P. Anne" -> ["j", "p", "anne"] style tokens. */
export function givenTokens(first: string): string[] {
  return first
    .toLowerCase()
    .replace(/\./g, ". ")
    .split(/[\s\-]+/)
    .map((t) => t.replace(/\.$/, ""))
    .filter(Boolean);
}

/**
 * Exact identity key. Two spellings with the same key are treated as the
 * same person with no review needed: differences are only case, spacing,
 * periods, LaTeX encoding, or name order.
 */
export function exactKey(n: PersonName): string {
  const last = [n.von, n.last].join(" ").toLowerCase().replace(/\s+/g, " ").trim();
  return `${last}|${givenTokens(n.first).join(" ")}|${n.jr.toLowerCase().replace(/\./g, "")}`;
}

export function lastKey(n: PersonName): string {
  return stripDiacritics([n.von, n.last].join(" ").toLowerCase()).replace(/[^a-z]/g, "");
}

export function personSlug(n: PersonName): string {
  return slugify(`${n.von} ${n.last} ${n.first}`);
}

/**
 * Are two given-name lists compatible, i.e. could they be the same person
 * if one of them was abbreviated? "J." ~ "John", "John" ~ "John A.".
 * Returns false when identical (that case is an exact match, not ambiguous).
 */
export function givenCompatible(a: string[], b: string[]): boolean {
  if (a.length === 0 || b.length === 0) return true;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = stripDiacritics(a[i]), y = stripDiacritics(b[i]);
    if (x === y) continue;
    const xi = x.length === 1, yi = y.length === 1;
    if ((xi && y.startsWith(x)) || (yi && x.startsWith(y))) continue;
    return false;
  }
  return true;
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}
