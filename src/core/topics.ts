/**
 * Topic nodes, from the `keywords` field of each entry.
 *
 * A topic is a keyword used by at least `minPapers` papers (default 2): a
 * keyword on a single paper groups nothing. Keywords are merged only when
 * they are identical after ignoring case, spacing and hyphens
 * ("Graph neural networks" = "graph-neural networks"); anything else stays
 * separate. Topics are never invented: with no keywords there are no topics.
 *
 * Topics are opt-in (CLI `--topics keywords`). `source: "titles"` uses words that recur in titles instead, for
 * files without keywords. Those topics are marked `attrs.fromTitles`.
 */
import type { Graph, GraphEdge, GraphNode } from "./schema.js";
import { slugify } from "./latex.js";

export interface TopicOptions {
  /** "keywords" (default), "titles" (recurring title words, opt-in) or "off". */
  source?: "keywords" | "titles" | "off";
  /** A topic needs at least this many papers. Default 2. */
  minPapers?: number;
  /** At most this many topics, the most used first. Default 12. */
  max?: number;
}

/** Keywords that describe the entry for the tool, not the research. */
const NOT_TOPICS = new Set(["featured", "selected", "own", "mine", "highlight", "mypapers", "preprint", "talk", "poster"]);

const STOP = new Set(("a an and are as at be by for from in into is it its of on or over the to under via with without " +
  "using towards toward new novel approach approaches method methods study studies analysis based case results " +
  "large small long short learning model models data paper review survey").split(" "));

export const topicKey = (s: string) => s.toLowerCase().normalize("NFKC").replace(/[-_\s]+/g, " ").trim();

/** Split a BibTeX keywords field: commas or semicolons separate keywords. */
export function splitKeywords(raw: string): string[] {
  return raw.split(/[,;]/).map((k) => k.replace(/[{}]/g, "").replace(/\s+/g, " ").trim()).filter(Boolean)
    .filter((k) => !NOT_TOPICS.has(topicKey(k)));
}

function titleTerms(title: string): string[] {
  const words = title.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, " ").split(/\s+/).filter((w) => w.length >= 4 && !STOP.has(w));
  return [...new Set(words)];
}

/** Adds topic nodes and paper→topic "about" edges to a graph (in place) and returns it. */
export function addTopics(graph: Graph, opts: TopicOptions = {}): Graph {
  const source = opts.source ?? "keywords";
  if (source === "off") return graph;
  const minPapers = opts.minPapers ?? 2;
  const max = opts.max ?? 12;

  const groups = new Map<string, { labels: Map<string, number>; papers: Set<string> }>();
  for (const p of graph.nodes) {
    if (p.type !== "paper") continue;
    const terms = source === "titles"
      ? titleTerms(p.label)
      : Array.isArray(p.attrs.keywords) ? (p.attrs.keywords as string[]) : [];
    for (const t of terms) {
      const k = topicKey(t);
      if (!k) continue;
      const g = groups.get(k) ?? { labels: new Map(), papers: new Set() };
      g.labels.set(t, (g.labels.get(t) ?? 0) + 1);
      g.papers.add(p.id);
      groups.set(k, g);
    }
  }

  const chosen = [...groups.entries()].filter(([, g]) => g.papers.size >= minPapers)
    .sort((a, b) => b[1].papers.size - a[1].papers.size || a[0].localeCompare(b[0])).slice(0, max);

  const ids = new Set(graph.nodes.map((n) => n.id));
  for (const [k, g] of chosen) {
    // The spelling used most often; ties go to the one with capitals (usually the deliberate one).
    let label = [...g.labels.entries()].sort((a, b) => b[1] - a[1] || Number(b[0] !== b[0].toLowerCase()) - Number(a[0] !== a[0].toLowerCase()))[0][0];
    if (label === label.toLowerCase()) label = label.charAt(0).toUpperCase() + label.slice(1);
    let id = `topic:${slugify(k) || "topic"}`;
    while (ids.has(id)) id += "-x";
    ids.add(id);
    const node: GraphNode = { id, type: "topic", label, attrs: { paperCount: g.papers.size } };
    if (source === "titles") node.attrs.fromTitles = true;
    graph.nodes.push(node);
    for (const pid of g.papers) {
      const e: GraphEdge = { id: `${pid}->${id}`, source: pid, target: id, type: "about", attrs: {} };
      graph.edges.push(e);
    }
  }
  return graph;
}
