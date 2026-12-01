/**
 * Small, factual highlights of a record: who you write with most, where you
 * publish most, and papers per year. Everything is counted from the graph;
 * ties are reported as ties, never broken by guessing.
 */
import type { Graph, GraphNode } from "./schema.js";

export interface Highlight { label: string; count: number; id: string }

export interface Insights {
  papers: number;
  /** Most shared papers with the profile owner (needs meta.self). Several on a tie. */
  topCollaborators: Highlight[];
  /** Conference or journal with the most papers. Several on a tie. */
  topVenues: Highlight[];
  /** Topics with the most papers. */
  topTopics: Highlight[];
  /** [year, papers] for every year from the first to the last, including empty years. */
  perYear: [number, number][];
  busiestYear?: [number, number];
}

const top = (counts: Map<string, number>, byId: Map<string, GraphNode>, limit = 3): Highlight[] => {
  const best = Math.max(0, ...counts.values());
  if (best === 0) return [];
  return [...counts.entries()].filter(([, c]) => c === best).slice(0, limit)
    .map(([id, count]) => ({ id, count, label: byId.get(id)?.label ?? id }));
};

export function insights(graph: Graph): Insights {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const papers = graph.nodes.filter((n) => n.type === "paper");
  const self = graph.meta.self;
  const authorsOf = new Map<string, string[]>();
  const venueCount = new Map<string, number>();
  const topicCount = new Map<string, number>();
  for (const e of graph.edges) {
    if (e.type === "authored") authorsOf.set(e.target, [...(authorsOf.get(e.target) ?? []), e.source]);
    else if (e.type === "published_in") venueCount.set(e.target, (venueCount.get(e.target) ?? 0) + 1);
    else if (e.type === "about") topicCount.set(e.target, (topicCount.get(e.target) ?? 0) + 1);
  }
  const co = new Map<string, number>();
  if (self) for (const list of authorsOf.values()) {
    if (!list.includes(self)) continue;
    for (const a of list) if (a !== self) co.set(a, (co.get(a) ?? 0) + 1);
  }
  const ys = papers.map((p) => p.attrs.year).filter((y): y is number => typeof y === "number");
  const perYear: [number, number][] = [];
  if (ys.length) {
    const y0 = Math.min(...ys), y1 = Math.max(...ys);
    for (let y = y0; y <= y1; y++) perYear.push([y, ys.filter((v) => v === y).length]);
  }
  const busiest = perYear.reduce<[number, number] | undefined>((b, p) => (!b || p[1] > b[1] ? p : b), undefined);
  return {
    papers: papers.length,
    topCollaborators: top(co, byId),
    topVenues: top(venueCount, byId),
    topTopics: [...topicCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, count]) => ({ id, count, label: byId.get(id)?.label ?? id })),
    perYear,
    busiestYear: busiest && busiest[1] > 0 ? busiest : undefined,
  };
}
