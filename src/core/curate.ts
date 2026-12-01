/**
 * Curated subsets for a homepage graphic. A curated view is always an induced
 * subgraph of the full graph: it selects papers and keeps exactly their real
 * authors and venues. Nothing is added.
 */
import type { Graph, GraphNode } from "./schema.js";

export interface CurateOptions {
  /** "featured": papers marked featured; "recent": newest papers; "auto": featured if any, else recent. */
  mode?: "auto" | "featured" | "recent";
  /** Keep only papers from this year onward. */
  since?: number;
  /** Maximum number of papers. */
  maxPapers?: number;
}

export function curate(full: Graph, opts: CurateOptions = {}): Graph {
  const papers = full.nodes.filter((n) => n.type === "paper");
  const hasFeatured = papers.some((p) => p.attrs.featured);
  const mode = opts.mode === "auto" || !opts.mode ? (hasFeatured ? "featured" : "recent") : opts.mode;
  const max = opts.maxPapers ?? (mode === "featured" ? Infinity : 15);
  const year = (n: GraphNode) => (typeof n.attrs.year === "number" ? n.attrs.year : 0);

  let picked = papers.filter((p) => (mode === "featured" ? p.attrs.featured : true));
  if (opts.since) picked = picked.filter((p) => year(p) >= opts.since!);
  picked = picked.sort((a, b) => year(b) - year(a) || a.id.localeCompare(b.id)).slice(0, max);

  const keep = new Set(picked.map((p) => p.id));
  // Topics stay in the full view; the homepage graphic shows people and venues only.
  const isTopic = new Set(full.nodes.filter((n) => n.type === "topic").map((n) => n.id));
  const edges = full.edges.filter((e) => (keep.has(e.source) || keep.has(e.target)) && !isTopic.has(e.source) && !isTopic.has(e.target));
  for (const e of edges) { keep.add(e.source); keep.add(e.target); }

  const parts: string[] = [];
  parts.push(mode === "featured" ? "papers marked featured" : "most recent papers");
  if (opts.since) parts.push(`since ${opts.since}`);
  if (Number.isFinite(max)) parts.push(`up to ${max}`);

  return {
    ...full,
    meta: { ...full.meta, view: "home", selection: `${picked.length} ${parts.join(", ")}` },
    nodes: full.nodes.filter((n) => keep.has(n.id)).map((n) => ({ ...n, attrs: { ...n.attrs } })),
    edges: edges.map((e) => ({ ...e })),
  };
}
