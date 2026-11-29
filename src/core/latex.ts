/** Convert the LaTeX commonly found in BibTeX fields into plain Unicode. */

const ACCENTS: Record<string, string> = {
  "`": "̀", "'": "́", "^": "̂", "~": "̃", "=": "̄",
  u: "̆", ".": "̇", '"': "̈", r: "̊", H: "̋",
  v: "̌", d: "̣", c: "̧", k: "̨", b: "̱",
};

const SYMBOLS: Record<string, string> = {
  ss: "ß", o: "ø", O: "Ø", aa: "å", AA: "Å", ae: "æ", AE: "Æ", oe: "œ",
  OE: "Œ", l: "ł", L: "Ł", i: "ı", j: "ȷ", dh: "ð", DH: "Ð", th: "þ",
  TH: "Þ", ng: "ŋ", NG: "Ŋ", "&": "&", "%": "%", $: "$", "#": "#",
  _: "_", "{": "{", "}": "}", textendash: "–", textemdash: "—",
  textquoteright: "’", textquoteleft: "‘", ldots: "…", dots: "…",
  textregistered: "®", texttrademark: "™", copyright: "©", "\\": " ",
};

const GREEK: Record<string, string> = Object.fromEntries(
  "alpha:α beta:β gamma:γ delta:δ epsilon:ε zeta:ζ eta:η theta:θ iota:ι kappa:κ lambda:λ mu:μ nu:ν xi:ξ pi:π rho:ρ sigma:σ tau:τ phi:φ chi:χ psi:ψ omega:ω Gamma:Γ Delta:Δ Theta:Θ Lambda:Λ Pi:Π Sigma:Σ Phi:Φ Psi:Ψ Omega:Ω"
    .split(" ").map((p) => p.split(":") as [string, string]),
);

export function latexToUnicode(input: string): string {
  let s = input;
  // Accent commands: \"{u}, \"u, {\"u}, \c{c}, \'\i
  s = s.replace(
    /\{?\\([`'^~="."]|[uvHrdckb](?![a-zA-Z]))\s*(?:\{\\?([a-zA-Z])\}|\\?([a-zA-Z]))\}?/g,
    (_m, acc: string, a?: string, b?: string) => {
      let base = (a ?? b ?? "");
      if (base === "i") base = "i";
      const mark = ACCENTS[acc];
      return mark ? (base + mark).normalize("NFC") : base;
    },
  );
  // Named symbols: \ss, {\o}, \&, \textendash{}
  s = s.replace(/\\([a-zA-Z]+(?:\{\}|\s?)|[&%$#_{}\\])/g, (_m, raw: string) => {
    const name = raw.replace(/\{\}|\s/g, "");
    if (name in SYMBOLS) return SYMBOLS[name];
    if (name in GREEK) return GREEK[name];
    // Formatting commands such as \emph{..} or \textit{..}: keep their argument.
    return "";
  });
  s = s
    .replace(/---/g, "—")
    .replace(/--/g, "–")
    .replace(/``|''/g, '"')
    .replace(/~/g, " ")
    .replace(/\$([^$]*)\$/g, "$1")
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return s.normalize("NFC");
}

/** Remove diacritics: "Müller" -> "Muller". Used only to *detect* near-duplicates. */
export function stripDiacritics(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ß/g, "ss").replace(/[øØ]/g, "o").replace(/[łŁ]/g, "l")
    .replace(/æ/g, "ae").replace(/œ/g, "oe").replace(/ı/g, "i");
}

export function slugify(s: string): string {
  return stripDiacritics(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
