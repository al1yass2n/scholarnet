/**
 * Deterministic force layout, shared by the CLI (precomputed positions and
 * static SVG) and the web component. Papers drift left-to-right by year, so
 * the picture reads as a timeline of the record; authors and venues settle
 * around the papers they connect to.
 */
import {
  forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY,
  type SimulationLinkDatum, type SimulationNodeDatum,
} from "d3-force";
import type { Graph } from "./schema.js";

export interface LayoutOptions {
  width?: number;
  height?: number;
  ticks?: number;
  seed?: number;
}

type N = SimulationNodeDatum & { id: string; type: string; year?: number; degree: number };

export function nodeRadius(type: string, degree: number): number {
  switch (type) {
    case "paper": return 4.5;
    case "author": return 3.5 + Math.sqrt(degree) * 2.2;
    case "conference":
    case "journal": return 5 + Math.sqrt(degree) * 2.4;
    default: return 5;
  }
}

/** Mulberry32: small seeded PRNG so the same input always gives the same picture. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function layoutGraph(graph: Graph, opts: LayoutOptions = {}): Graph {
  const width = opts.width ?? 1000;
  const height = opts.height ?? 640;
  const degree = new Map<string, number>();
  for (const e of graph.edges) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }
  const years = graph.nodes.map((n) => n.attrs.year).filter((y): y is number => typeof y === "number");
  const y0 = Math.min(...years), y1 = Math.max(...years);
  const xForYear = (y: number) =>
    years.length && y1 > y0 ? -width * 0.38 + ((y - y0) / (y1 - y0)) * width * 0.76 : 0;

  const rand = seeded(opts.seed ?? 7);
  const nodes: N[] = graph.nodes.map((n, i) => {
    const year = typeof n.attrs.year === "number" ? n.attrs.year : undefined;
    // Seeded start positions; papers start near their year column.
    const angle = i * 2.399963; // golden angle
    const r = 30 + Math.sqrt(i) * 18;
    return {
      id: n.id, type: n.type, year, degree: degree.get(n.id) ?? 0,
      x: year !== undefined ? xForYear(year) + (rand() - 0.5) * 40 : Math.cos(angle) * r,
      y: Math.sin(angle) * r,
    };
  });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const links: SimulationLinkDatum<N>[] = graph.edges
    .filter((e) => byId.has(e.source) && byId.has(e.target))
    .map((e) => ({ source: e.source, target: e.target }));

  const sim = forceSimulation(nodes)
    .randomSource(rand)
    .force("link", forceLink<N, SimulationLinkDatum<N>>(links).id((d) => d.id)
      .distance((l) => ((l.target as N).type === "paper" ? 55 : 70))
      .strength((l) => 1 / Math.min((l.source as N).degree, (l.target as N).degree) * 0.9))
    .force("charge", forceManyBody<N>().strength((d) => (d.type === "paper" ? -140 : -180 - d.degree * 8)).distanceMax(420))
    .force("collide", forceCollide<N>().radius((d) => nodeRadius(d.type, d.degree) + (d.type === "paper" ? 8 : 12)).iterations(2))
    .force("x", forceX<N>((d) => (d.year !== undefined ? xForYear(d.year) : 0))
      .strength((d) => (d.type === "paper" && d.year !== undefined ? 0.12 : 0.02)))
    .force("y", forceY<N>(0).strength((d) => (d.type === "paper" ? 0.05 : 0.035)))
    .stop();

  const ticks = opts.ticks ?? 400;
  for (let i = 0; i < ticks; i++) sim.tick();

  // Fit into the requested box, preserving aspect ratio.
  const xs = nodes.map((n) => n.x!), ys = nodes.map((n) => n.y!);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  // Leave room at the sides for labels, which are centred on their node.
  const padX = 110, padY = 44;
  const s = Math.min((width - 2 * padX) / Math.max(1, maxX - minX), (height - 2 * padY) / Math.max(1, maxY - minY), 3);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  return {
    ...graph,
    nodes: graph.nodes.map((n) => {
      const p = byId.get(n.id)!;
      return { ...n, x: round(width / 2 + (p.x! - cx) * s), y: round(height / 2 + (p.y! - cy) * s) };
    }),
  };
}

const round = (v: number) => Math.round(v * 10) / 10;

export interface LabelCandidate {
  id: string;
  x: number;
  /** Baseline y of the label. */
  y: number;
  text: string;
}

/**
 * Greedy label placement: keep candidates in priority order and drop any
 * label whose estimated box overlaps one already kept.
 */
export function placeLabels(cands: LabelCandidate[], fontSize: number): Set<string> {
  const kept: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const out = new Set<string>();
  for (const c of cands) {
    const w = c.text.length * fontSize * 0.56;
    const box = { x0: c.x - w / 2 - 2, x1: c.x + w / 2 + 2, y0: c.y - fontSize, y1: c.y + 3 };
    if (kept.some((k) => k.x0 < box.x1 && box.x0 < k.x1 && k.y0 < box.y1 && box.y0 < k.y1)) continue;
    kept.push(box);
    out.add(c.id);
  }
  return out;
}

/**
 * Year ticks for the timeline axis: each year sits at the mean x of its
 * papers (the layout pulls papers toward their year), thinned so labels
 * never overlap.
 */
export function yearTicks(nodes: { type: string; x?: number; attrs: Record<string, unknown> }[], minGap = 34): { year: number; x: number }[] {
  const sums = new Map<number, { s: number; n: number }>();
  for (const n of nodes) {
    if (n.type !== "paper" || typeof n.attrs.year !== "number" || n.x === undefined) continue;
    const a = sums.get(n.attrs.year) ?? { s: 0, n: 0 };
    a.s += n.x; a.n++;
    sums.set(n.attrs.year, a);
  }
  const ticks = [...sums].map(([year, a]) => ({ year, x: a.s / a.n })).sort((a, b) => a.year - b.year);
  const out: { year: number; x: number }[] = [];
  for (const t of ticks) {
    // Keep years in order left to right; skip any that would collide or run backwards.
    const prev = out[out.length - 1];
    if (!prev || t.x - prev.x >= minGap) out.push(t);
  }
  return out;
}
