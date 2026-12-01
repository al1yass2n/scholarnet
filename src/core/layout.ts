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
import type { Graph, TimeBand } from "./schema.js";

export interface LayoutOptions {
  width?: number;
  height?: number;
  ticks?: number;
  seed?: number;
}

type N = SimulationNodeDatum & { id: string; type: string; year?: number; degree: number };

export function nodeRadius(type: string, degree: number): number {
  switch (type) {
    case "paper": return 5;
    // Capped, so one very prolific author or venue doesn't swallow the picture.
    case "author": return 4 + Math.sqrt(Math.min(degree, 40)) * 2.7;
    case "conference":
    case "journal": return 5 + Math.sqrt(Math.min(degree, 60)) * 2.4;
    case "topic": return 4.5 + Math.sqrt(Math.min(degree, 60)) * 1.6;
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

/** Records at least this large get year bands on the timeline. */
export const BAND_MIN_PAPERS = 60;
export const BAND_MIN_SPAN = 12;

/**
 * Plan the time axis. Short records get one column per year (null: linear
 * scale). Long ones keep the last five years as single columns and group
 * older years into five-year bands; each column's width grows with the
 * square root of its paper count, so busy periods get room.
 */
export function timeBands(paperYears: number[]): Omit<TimeBand, "x" | "x0" | "x1">[] | null {
  if (!paperYears.length) return null;
  const y0 = Math.min(...paperYears), y1 = Math.max(...paperYears);
  if (paperYears.length < BAND_MIN_PAPERS || y1 - y0 + 1 < BAND_MIN_SPAN) return null;
  const cols: { from: number; to: number }[] = [];
  const cut = y1 - 4;
  for (let y = y1; y >= cut; y--) cols.unshift({ from: y, to: y });
  for (let to = cut - 1; to >= y0; to -= 5) cols.unshift({ from: Math.max(y0, to - 4), to });
  return cols.map((c) => ({
    ...c,
    label: c.from === c.to ? String(c.from) : `${c.from}–${String(c.to).slice(-2)}`,
    papers: paperYears.filter((y) => y >= c.from && y <= c.to).length,
  }));
}

/**
 * Lay out a graph. x/y is a clean force layout, where people, venues and
 * papers settle by who and what they connect to. tx/ty is the optional
 * timeline layout (papers placed left to right by year), with meta.axis
 * describing its columns when older years are grouped into bands.
 */
export function layoutGraph(graph: Graph, opts: LayoutOptions = {}): Graph {
  const width = opts.width ?? 1000;
  const height = opts.height ?? 640;
  const degree = new Map<string, number>();
  for (const e of graph.edges) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }
  const paperYears = graph.nodes.filter((n) => n.type === "paper" && typeof n.attrs.year === "number").map((n) => n.attrs.year as number);
  const paperCount = graph.nodes.filter((n) => n.type === "paper").length;

  const net = simulateNetwork(graph, degree, paperCount, opts);
  const fitN = fit(net, width, height);
  const plan = timeBands(paperYears);
  const timeline = plan ? simulateBanded(graph, degree, plan, width, opts) : simulateLinear(graph, degree, width, opts);
  const fitT = fit(timeline.pos, width, height);
  const meta = { ...graph.meta };
  delete meta.axis;
  const out: Graph = {
    ...graph,
    meta,
    nodes: graph.nodes.map((n) => {
      const [x, y] = fitN(net.get(n.id)!);
      const [tx, ty] = fitT(timeline.pos.get(n.id)!);
      return { ...n, x, y, tx, ty };
    }),
  };
  if (plan && timeline.cols) {
    out.meta.axis = timeline.cols.map((c) => ({ ...c, x: fitT([c.x, 0])[0], x0: fitT([c.x0, 0])[0], x1: fitT([c.x1, 0])[0] }));
  }
  return out;
}

type Pos = Map<string, [number, number]>;

/** Fit positions into the requested box, preserving aspect ratio. */
function fit(pos: Pos, width: number, height: number): (p: [number, number]) => [number, number] {
  const xs = [...pos.values()].map((p) => p[0]), ys = [...pos.values()].map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  // Leave room at the sides for labels, which are centred on their node.
  const padX = 110, padY = 44;
  const s = Math.min((width - 2 * padX) / Math.max(1, maxX - minX), (height - 2 * padY) / Math.max(1, maxY - minY), 3);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  return (p) => [round(width / 2 + (p[0] - cx) * s), round(height / 2 + (p[1] - cy) * s)];
}

function makeNodes(graph: Graph, degree: Map<string, number>, rand: () => number, xFor: (year: number) => number): N[] {
  return graph.nodes.map((n, i) => {
    const year = typeof n.attrs.year === "number" ? n.attrs.year : undefined;
    // Seeded start positions; papers start near their year column.
    const angle = i * 2.399963; // golden angle
    const r = 30 + Math.sqrt(i) * 18;
    return {
      id: n.id, type: n.type, year, degree: degree.get(n.id) ?? 0,
      x: year !== undefined ? xFor(year) + (rand() - 0.5) * 40 : Math.cos(angle) * r,
      y: Math.sin(angle) * r,
    };
  });
}

const posOf = (nodes: N[]): Pos => new Map(nodes.map((n) => [n.id, [n.x!, n.y!]]));

/** The original layout for short records: papers pulled to a linear year scale. */
function simulateLinear(graph: Graph, degree: Map<string, number>, width: number, opts: LayoutOptions): { pos: Pos; cols?: undefined } {
  const years = graph.nodes.map((n) => n.attrs.year).filter((y): y is number => typeof y === "number");
  const y0 = Math.min(...years), y1 = Math.max(...years);
  const xForYear = (y: number) =>
    years.length && y1 > y0 ? -width * 0.38 + ((y - y0) / (y1 - y0)) * width * 0.76 : 0;
  const rand = seeded(opts.seed ?? 7);
  const nodes = makeNodes(graph, degree, rand, xForYear);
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
  return { pos: posOf(nodes) };
}

/**
 * Long records: papers are held firmly in their year or band column, and
 * people and venues sit at the mean column of their papers, so each era of
 * a career reads as its own region instead of collapsing into one ball.
 */
function simulateBanded(graph: Graph, degree: Map<string, number>, plan: NonNullable<ReturnType<typeof timeBands>>, width: number, opts: LayoutOptions) {
  const unit = width * 1.6 / plan.reduce((s, c) => s + Math.sqrt(c.papers + 4), 0);
  let x = 0;
  const cols = plan.map((c) => {
    const w = Math.sqrt(c.papers + 4) * unit;
    const col = { ...c, x0: x, x: x + w / 2, x1: x + w };
    x += w;
    return col;
  });
  const colFor = (y: number) => cols.find((c) => y >= c.from && y <= c.to) ?? (y < cols[0].from ? cols[0] : cols[cols.length - 1]);
  const xForYear = (y: number) => {
    const c = colFor(y);
    const span = c.to - c.from;
    return span ? c.x0 + (c.x1 - c.x0) * (0.18 + 0.64 * (y - c.from) / span) : c.x;
  };

  // Targets for undated nodes: the mean x of their dated neighbours.
  const target = new Map<string, number>();
  for (const n of graph.nodes) if (typeof n.attrs.year === "number") target.set(n.id, xForYear(n.attrs.year));
  const acc = new Map<string, { s: number; k: number }>();
  for (const e of graph.edges) {
    for (const [a, b] of [[e.source, e.target], [e.target, e.source]]) {
      const t = target.get(b);
      if (t === undefined || target.has(a)) continue;
      const v = acc.get(a) ?? { s: 0, k: 0 };
      v.s += t; v.k++;
      acc.set(a, v);
    }
  }
  const mid = x / 2;
  const goal = (d: N) => d.year !== undefined ? xForYear(d.year) : acc.has(d.id) ? acc.get(d.id)!.s / acc.get(d.id)!.k : mid;

  const rand = seeded(opts.seed ?? 7);
  const nodes = makeNodes(graph, degree, rand, xForYear);
  for (const n of nodes) if (n.year === undefined) n.x = goal(n) + (rand() - 0.5) * 40;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const links: SimulationLinkDatum<N>[] = graph.edges
    .filter((e) => byId.has(e.source) && byId.has(e.target))
    .map((e) => ({ source: e.source, target: e.target }));
  // Hubs (you, a long-time venue) touch every era: let their links stretch.
  const hub = (d: N) => d.degree > 30;
  const sim = forceSimulation(nodes)
    .randomSource(rand)
    .force("link", forceLink<N, SimulationLinkDatum<N>>(links).id((d) => d.id)
      .distance((l) => ((l.target as N).type === "paper" ? 45 : 60))
      .strength((l) => {
        const a = l.source as N, b = l.target as N;
        return (hub(a) || hub(b) ? 0.02 : 0.35 / Math.min(a.degree, b.degree));
      }))
    .force("charge", forceManyBody<N>().strength((d) => (d.type === "paper" ? -60 : -120 - Math.min(d.degree, 40) * 4)).distanceMax(260))
    .force("collide", forceCollide<N>().radius((d) => nodeRadius(d.type, d.degree) + (d.type === "paper" ? 5 : 10)).iterations(2))
    .force("x", forceX<N>(goal).strength((d) => (d.type === "paper" ? 0.6 : hub(d) ? 0.3 : 0.25)))
    .force("y", forceY<N>(0).strength((d) => (d.type === "paper" ? 0.012 : 0.02)))
    .stop();
  const ticks = opts.ticks ?? 500;
  for (let i = 0; i < ticks; i++) sim.tick();
  return { pos: posOf(nodes), cols };
}

/**
 * The default layout: a plain force layout. Coauthor groups and venues form
 * neighbourhoods. Hubs (you, a venue used throughout) connect to nearly
 * everything, so they don't pull on the layout; they're placed at the
 * centre of what they connect to afterwards.
 */
function simulateNetwork(graph: Graph, degree: Map<string, number>, paperCount: number, opts: LayoutOptions): Pos {
  const rand = seeded(opts.seed ?? 7);
  const nodes = makeNodes(graph, degree, rand, () => 0);
  for (const n of nodes) n.year = undefined;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const links: SimulationLinkDatum<N>[] = graph.edges
    .filter((e) => byId.has(e.source) && byId.has(e.target))
    .map((e) => ({ source: e.source, target: e.target }));
  const small = paperCount < 80;
  if (small) {
    // Small records: every link pulls, which keeps close collaborators near you.
    const sim = forceSimulation(nodes)
      .randomSource(rand)
      .force("link", forceLink<N, SimulationLinkDatum<N>>(links).id((d) => d.id)
        .distance((l) => ((l.target as N).type === "paper" ? 55 : 70))
        .strength((l) => 1 / Math.min((l.source as N).degree, (l.target as N).degree) * 0.9))
      .force("charge", forceManyBody<N>().strength((d) => (d.type === "paper" ? -140 : -180 - d.degree * 8)).distanceMax(420))
      .force("collide", forceCollide<N>().radius((d) => nodeRadius(d.type, d.degree) + (d.type === "paper" ? 8 : 12)).iterations(2))
      .force("x", forceX<N>(0).strength(0.035))
      .force("y", forceY<N>(0).strength(0.05))
      .stop();
    const ticks = opts.ticks ?? 400;
    for (let i = 0; i < ticks; i++) sim.tick();
    return posOf(nodes);
  }
  const hub = (d: N) => d.type !== "paper" && d.degree > 30;
  const sim = forceSimulation(nodes)
    .randomSource(rand)
    .force("link", forceLink<N, SimulationLinkDatum<N>>(links).id((d) => d.id)
      .distance((l) => ((l.target as N).type === "paper" ? (small ? 60 : 40) : (small ? 75 : 55)))
      .strength((l) => {
        const a = l.source as N, b = l.target as N;
        return hub(a) || hub(b) ? 0 : 0.9 / Math.min(a.degree, b.degree);
      }))
    .force("charge", forceManyBody<N>().strength((d) => (hub(d) ? 0 : d.type === "paper" ? (small ? -150 : -40) : (small ? -220 : -90) - Math.min(d.degree, 40) * (small ? 8 : 3))).distanceMax(small ? 420 : 220))
    .force("collide", forceCollide<N>().radius((d) => nodeRadius(d.type, d.degree) + (d.type === "paper" ? (small ? 8 : 5) : 12)).iterations(2))
    .force("x", forceX<N>(0).strength(small ? 0.05 : 0.03))
    .force("y", forceY<N>(0).strength(small ? 0.07 : 0.03))
    .stop();
  const ticks = opts.ticks ?? 500;
  for (let i = 0; i < ticks; i++) sim.tick();
  for (const h of nodes.filter(hub)) {
    const nb = links.filter((l) => l.source === h || l.target === h).map((l) => (l.source === h ? l.target : l.source) as N);
    if (!nb.length) continue;
    h.x = nb.reduce((s, n) => s + n.x!, 0) / nb.length;
    h.y = nb.reduce((s, n) => s + n.y!, 0) / nb.length;
  }
  return posOf(nodes);
}

const round = (v: number) => Math.round(v * 10) / 10;

export interface LabelCandidate {
  id: string;
  x: number;
  /** Baseline y of the label, above its node. */
  y: number;
  /** Baseline y below the node, tried when the spot above is taken. */
  below?: number;
  text: string;
}

/**
 * Greedy label placement: keep candidates in priority order, try above the
 * node and then below it, and drop any label that still overlaps one already
 * kept. Returns the chosen baseline y for each kept label.
 */
export function placeLabels(cands: LabelCandidate[], fontSize: number, obstacles: { id: string; x: number; y: number; r: number }[] = []): Map<string, number> {
  const kept: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const out = new Map<string, number>();
  for (const c of cands) {
    const w = c.text.length * fontSize * 0.56;
    for (const y of c.below === undefined ? [c.y] : [c.y, c.below]) {
      const box = { x0: c.x - w / 2 - 2, x1: c.x + w / 2 + 2, y0: y - fontSize, y1: y + 3 };
      if (kept.some((k) => k.x0 < box.x1 && box.x0 < k.x1 && k.y0 < box.y1 && box.y0 < k.y1)) continue;
      // Don't write over another node (its own node is fine).
      if (obstacles.some((o) => o.id !== c.id &&
        Math.hypot(o.x - Math.max(box.x0, Math.min(o.x, box.x1)), o.y - Math.max(box.y0, Math.min(o.y, box.y1))) < o.r)) continue;
      kept.push(box);
      out.set(c.id, y);
      break;
    }
  }
  return out;
}

/**
 * Year ticks for the timeline axis: each year sits at the mean x of its
 * papers (the layout pulls papers toward their year), thinned so labels
 * never overlap.
 */
export function yearTicks(nodes: { type: string; x?: number; tx?: number; attrs: Record<string, unknown> }[]): { year: number; x: number }[] {
  // Timeline positions when the graph has them, else the plain layout's.
  const pts: [number, number][] = [];
  for (const n of nodes) {
    const x = n.tx ?? n.x;
    if (n.type === "paper" && typeof n.attrs.year === "number" && x !== undefined) pts.push([n.attrs.year, x]);
  }
  const years = [...new Set(pts.map((p) => p[0]))].sort((a, b) => a - b);
  if (years.length < 2) return years.map((year) => ({ year, x: pts.length ? pts.reduce((s, p) => s + p[1], 0) / pts.length : 0 }));
  // Least-squares line x = a + b·year through the papers: evenly spaced, in
  // order, and every year that has a paper gets a tick (none are dropped).
  const my = pts.reduce((s, p) => s + p[0], 0) / pts.length, mx = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  let num = 0, den = 0;
  for (const [y, x] of pts) { num += (y - my) * (x - mx); den += (y - my) ** 2; }
  let slope = den ? num / den : 0;
  // A layout with no left-to-right trend still gets a readable axis.
  if (!(slope > 0)) {
    const xs = pts.map((p) => p[1]);
    slope = (Math.max(...xs) - Math.min(...xs)) / (years[years.length - 1] - years[0] || 1);
  }
  return years.map((year) => ({ year, x: mx + (year - my) * slope }));
}

export interface AxisTick { label: string; x: number; x0: number; x1: number; from: number; to: number }

/**
 * Ticks for the time axis: the bands chosen by the layout when there are
 * any, otherwise one tick per year (see yearTicks). x0..x1 is the stretch of
 * the axis each tick covers, used to zoom into a period.
 */
export function axisTicks(graph: { meta: { axis?: TimeBand[] }; nodes: { type: string; x?: number; tx?: number; attrs: Record<string, unknown> }[] }): AxisTick[] {
  if (graph.meta.axis?.length) return graph.meta.axis.map((b) => ({ label: b.label, x: b.x, x0: b.x0, x1: b.x1, from: b.from, to: b.to }));
  const t = yearTicks(graph.nodes as { type: string; x?: number; tx?: number; attrs: Record<string, unknown> }[]);
  // Short labels ('19) when full years would touch, so every year still has its own tick.
  const tight = t.some((v, i) => i > 0 && v.x - t[i - 1].x < 36);
  return t.map((v, i) => {
    const gapL = i ? (v.x - t[i - 1].x) / 2 : (t[1] ? (t[1].x - v.x) / 2 : 40);
    const gapR = i < t.length - 1 ? (t[i + 1].x - v.x) / 2 : gapL;
    return { label: tight ? `’${String(v.year).slice(2)}` : String(v.year), x: v.x, x0: v.x - gapL, x1: v.x + gapR, from: v.year, to: v.year };
  });
}
