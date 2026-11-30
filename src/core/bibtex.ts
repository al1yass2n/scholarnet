/**
 * A small, dependency-free BibTeX parser.
 *
 * Handles @string macros, # concatenation, braced and quoted values,
 * nested braces, @comment/@preamble, and records parse errors instead of
 * throwing so one bad entry does not sink the whole file.
 */

export interface BibEntry {
  type: string; // lower-case entry type, e.g. "article"
  key: string;
  /** Field values with macros expanded; LaTeX is NOT decoded yet. */
  fields: Record<string, string>;
  /** 1-based line where the entry starts, for error messages. */
  line: number;
  /** Entry type as written in the file, before normalization. */
  sourceType?: string;
  /** File the entry came from, when several files are combined. */
  source?: string;
  /** Fields as written (BibLaTeX names kept), for re-export. */
  rawFields?: Record<string, string>;
}

export interface BibParseResult {
  entries: BibEntry[];
  errors: { line: number; message: string }[];
}

const MONTHS: Record<string, string> = {
  jan: "1", feb: "2", mar: "3", apr: "4", may: "5", jun: "6",
  jul: "7", aug: "8", sep: "9", oct: "10", nov: "11", dec: "12",
};

export function parseBibtex(input: string): BibParseResult {
  // Strip a UTF-8 BOM, and blank out "%" comment lines (many tools write them
  // inside entries too). Line numbers are preserved.
  const src = input.replace(/^\uFEFF/, "").replace(/^[ \t]*%.*$/gm, "");
  const entries: BibEntry[] = [];
  const errors: BibParseResult["errors"] = [];
  const macros: Record<string, string> = { ...MONTHS };
  let i = 0;

  const lineAt = (pos: number) => {
    let n = 1;
    for (let k = 0; k < pos && k < src.length; k++) if (src[k] === "\n") n++;
    return n;
  };
  const skipWs = () => {
    while (i < src.length && /\s/.test(src[i])) i++;
  };
  const fail = (msg: string, at = i): never => {
    throw new ParseError(msg, at);
  };

  const readIdent = () => {
    const start = i;
    while (i < src.length && /[^\s,={}()"#%]/.test(src[i])) i++;
    return src.slice(start, i);
  };

  /** Read a {...} group; returns inner text with nested braces kept. */
  const readBraced = () => {
    const start = i;
    let depth = 0;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === "\\") { i++; continue; }
      if (c === "{") depth++;
      else if (c === "}") {
        depth--;
        if (depth === 0) { i++; return src.slice(start + 1, i - 1); }
      }
    }
    return fail("unterminated braced value", start);
  };

  const readQuoted = () => {
    const start = i;
    i++; // opening quote
    let depth = 0;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === "\\") { i++; continue; }
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === '"' && depth === 0) { i++; return src.slice(start + 1, i - 1); }
    }
    return fail("unterminated quoted value", start);
  };

  /** value := part ('#' part)* */
  const readValue = () => {
    let out = "";
    for (;;) {
      skipWs();
      const c = src[i];
      if (c === "{") out += readBraced();
      else if (c === '"') out += readQuoted();
      else if (c !== undefined && /[0-9]/.test(c)) {
        const s = i;
        while (i < src.length && /[0-9]/.test(src[i])) i++;
        out += src.slice(s, i);
      } else {
        const name = readIdent();
        if (!name) fail("expected a value");
        const m = macros[name.toLowerCase()];
        // Undefined macros are kept verbatim rather than dropped.
        out += m ?? name;
      }
      skipWs();
      if (src[i] === "#") { i++; continue; }
      return out;
    }
  };

  while (i < src.length) {
    const at = src.indexOf("@", i);
    if (at < 0) break;
    i = at + 1;
    const startLine = lineAt(at);
    try {
      skipWs();
      const type = readIdent().toLowerCase();
      skipWs();
      const open = src[i];
      if (open !== "{" && open !== "(") fail(`expected '{' after @${type}`);
      const close = open === "{" ? "}" : ")";
      if (type === "comment") {
        // @comment{...}: skip balanced group
        if (open === "{") readBraced(); else i = Math.max(i, src.indexOf(")", i) + 1);
        continue;
      }
      i++;
      skipWs();
      if (type === "preamble") {
        readValue(); skipWs();
        if (src[i] === close) i++;
        continue;
      }
      if (type === "string") {
        const name = readIdent();
        skipWs();
        if (src[i] !== "=") fail("expected '=' in @string");
        i++;
        macros[name.toLowerCase()] = readValue();
        skipWs();
        if (src[i] === close) i++;
        continue;
      }
      // Regular entry
      const keyStart = i;
      while (i < src.length && src[i] !== "," && src[i] !== close && !/\s/.test(src[i])) i++;
      const key = src.slice(keyStart, i).trim();
      if (!key) fail("missing citation key");
      const fields: Record<string, string> = {};
      for (;;) {
        skipWs();
        if (src[i] === ",") { i++; skipWs(); }
        if (src[i] === close) { i++; break; }
        if (i >= src.length) fail("unexpected end of file in entry");
        const name = readIdent().toLowerCase();
        if (!name) fail(`unexpected character '${src[i]}'`);
        skipWs();
        if (src[i] !== "=") fail(`expected '=' after field '${name}'`);
        i++;
        fields[name] = readValue();
      }
      entries.push({ type, key, fields, line: startLine });
    } catch (e) {
      if (!(e instanceof ParseError)) throw e;
      errors.push({ line: lineAt(e.pos), message: e.message });
      // Resync: continue scanning from the next line that starts with '@'.
      const next = src.slice(e.pos).search(/\n\s*@/);
      i = next < 0 ? src.length : e.pos + next + 1;
    }
  }
  return { entries, errors };
}

class ParseError extends Error {
  constructor(message: string, public pos: number) {
    super(message);
  }
}

/** Fields that are private, bulky or tool-specific, left out of exported BibTeX. */
const PRIVATE_FIELDS = /^(file|abstract|annote|annotation|groups|owner|timestamp|mendeley-.*|_.*|featured|keywords|comment|read|rating|priority|qualityassured)$/i;

/** Re-serialize an entry as clean BibTeX (macros already expanded). */
export function toBibtex(e: BibEntry): string {
  const fields = Object.entries(e.rawFields ?? e.fields).filter(([k, v]) => v && !PRIVATE_FIELDS.test(k));
  const width = Math.max(0, ...fields.map(([k]) => k.length));
  const body = fields.map(([k, v]) => `  ${k.padEnd(width)} = {${v.replace(/\s+/g, " ").trim()}}`).join(",\n");
  return `@${e.sourceType ?? e.type}{${e.key.replace(/~\d+$/, "")},\n${body}\n}`;
}
