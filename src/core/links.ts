/** Validate researcher profile identifiers and turn them into links. Nothing is looked up or guessed. */

export interface ProfileLinks {
  scholar?: string;
  orcid?: string;
  dblp?: string;
}

/** ORCID iDs carry an ISO 7064 MOD 11-2 check digit; verify it to catch typos. */
export function orcidUrl(input: string): string | undefined {
  const m = /^(?:https?:\/\/(?:www\.)?orcid\.org\/)?(\d{4})-?(\d{4})-?(\d{4})-?(\d{3}[\dX])\/?$/i.exec(input.trim());
  if (!m) return undefined;
  const digits = (m[1] + m[2] + m[3] + m[4]).toUpperCase();
  let total = 0;
  for (const c of digits.slice(0, 15)) total = (total + Number(c)) * 2;
  const r = (12 - (total % 11)) % 11;
  const check = r === 10 ? "X" : String(r);
  if (check !== digits[15]) return undefined;
  return `https://orcid.org/${m[1]}-${m[2]}-${m[3]}-${m[4].toUpperCase()}`;
}

export function scholarUrl(input: string): string | undefined {
  const s = input.trim();
  const fromUrl = /^https?:\/\/scholar\.google\.[a-z.]+\/citations\?(?:.*&)?user=([\w-]{12})\b/i.exec(s);
  const id = fromUrl?.[1] ?? (/^[\w-]{12}$/.test(s) ? s : undefined);
  return id ? `https://scholar.google.com/citations?user=${id}` : undefined;
}

export function dblpUrl(input: string): string | undefined {
  const s = input.trim();
  const url = /^https?:\/\/dblp\.(?:org|uni-trier\.de)\/(pid|pers\/hd)\/([\w./-]+?)(?:\.html)?\/?$/i.exec(s);
  if (url) return `https://dblp.org/${url[1].toLowerCase() === "pid" ? "pid" : "pers/hd"}/${url[2]}`;
  if (/^(\d+\/\d+(-\d+)?|[a-z]\/[\w-]+)$/i.test(s)) return `https://dblp.org/pid/${s}`;
  return undefined;
}

export function profileLinks(p: { scholar?: string; orcid?: string; dblp?: string }): { links: ProfileLinks; invalid: string[] } {
  const links: ProfileLinks = {};
  const invalid: string[] = [];
  const check = (k: keyof ProfileLinks, v: string | undefined, f: (s: string) => string | undefined) => {
    if (v === undefined || v === null || v === "") return;
    const u = f(String(v));
    if (u) links[k] = u; else invalid.push(`${k}: ${v}`);
  };
  check("scholar", p.scholar, scholarUrl);
  check("orcid", p.orcid, orcidUrl);
  check("dblp", p.dblp, dblpUrl);
  return { links, invalid };
}
