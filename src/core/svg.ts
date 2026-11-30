/** Render a laid-out graph as a static, self-contained SVG (homepages, slides, CVs, print). */
import { nodeRadius, placeLabels, axisTicks } from "./layout.js";
import type { Graph } from "./schema.js";
import { PALETTES, shapePath, type PaletteColors } from "./style.js";

export interface SvgOptions {
  theme?: "light" | "dark";
  /** Named preset from PALETTES (default "default"). */
  palette?: string;
  /** Explicit colours; override the palette (the web component passes its live CSS colours). */
  colors?: Partial<PaletteColors> & { ink?: string; surface?: string };
  /** Fill the background (default: transparent, so it sits on any page). */
  background?: boolean;
  /** Draw the graph title in the top-left corner. */
  title?: boolean;
  /** Label the self node and the N most connected other nodes. */
  labels?: number;
  /** Year axis under the graph, for the timeline layout (default false). */
  axis?: boolean;
}

export function renderSvg(graph: Graph, opts: SvgOptions = {}): string {
  const theme = opts.theme ?? "light";
  const pal = { ...(PALETTES[opts.palette ?? "default"] ?? PALETTES.default)[theme], ...stripUndef(opts.colors ?? {}) } as PaletteColors;
  const ink = opts.colors?.ink ?? (theme === "dark" ? "#eeeef0" : "#1d1d1f");
  const surface = opts.colors?.surface ?? (theme === "dark" ? "#111318" : "#fcfbf8");
  const color = (t: string) => (pal as unknown as Record<string, string>)[t] ?? "#8a8a8a";

  const nodes = graph.nodes.filter((n) => n.x !== undefined && n.y !== undefined);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const degree = new Map<string, number>();
  for (const e of graph.edges) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

  // Fit the drawing to its content.
  const xs = nodes.map((n) => n.x!), ys = nodes.map((n) => n.y!);
  const top = opts.title ? 96 : 34;
  const minX = Math.min(...xs) - 100, maxX = Math.max(...xs) + 100;
  const minY = Math.min(...ys) - top, maxY = Math.max(...ys) + (opts.axis ? 52 : 30);
  const W = Math.round(maxX - minX), H = Math.round(maxY - minY);

  const edgeSvg = graph.edges.map((e) => {
    const a = byId.get(e.source), b = byId.get(e.target);
    if (!a || !b) return "";
    const dash = e.attrs?.form === "abstract" ? ' stroke-dasharray="3 3"' : "";
    const venue = b.type === "conference" || b.type === "journal";
    const tint = venue ? ` stroke="${color(b.type)}" stroke-opacity="0.42"` : "";
    return `<path d="${arc(a.x!, a.y!, b.x!, b.y!)}"${dash}${tint}/>`;
  }).join("");

  const others = nodes.filter((n) => n.type !== "paper");
  const nLabels = opts.labels ?? (others.length <= 40 ? others.length : 16);
  const ranked = others
    .sort((a, b) => (b.id === graph.meta.self ? 1 : 0) - (a.id === graph.meta.self ? 1 : 0) ||
      (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0))
    .slice(0, nLabels);
  const labelled = placeLabels(ranked.map((n) => ({
    id: n.id, x: n.x!, y: n.y! - nodeRadius(n.type, degree.get(n.id) ?? 0) - 6,
    below: n.y! + nodeRadius(n.type, degree.get(n.id) ?? 0) + 18, text: n.label,
  })), 12);

  const order = (t: string) => (t === "paper" ? 0 : 1);
  const nodeSvg = [...nodes].sort((a, b) => order(a.type) - order(b.type)).map((n) => {
    const r = nodeRadius(n.type, degree.get(n.id) ?? 0);
    const self = graph.meta.self === n.id
      ? `<circle r="${r * 3.2}" fill="url(#rg-halo)"/><circle r="${r + 4}" fill="none" stroke="${pal.self}" stroke-width="2"/>` : "";
    return `<g transform="translate(${n.x},${n.y})"><title>${esc(n.label)}</title>${self}<path d="${shapePath(n.type, r)}" fill="${color(n.type)}" stroke="${surface}" stroke-width="1.5"/></g>`;
  }).join("");

  const labelSvg = nodes.filter((n) => labelled.has(n.id)).map((n) => {
    const r = nodeRadius(n.type, degree.get(n.id) ?? 0);
    const w = n.id === graph.meta.self ? ' font-weight="700"' : "";
    return `<text x="${n.x}" y="${labelled.get(n.id) ?? n.y! - r - 6}"${w}>${esc(n.label)}</text>`;
  }).join("");

  const ticks = opts.axis ? axisTicks(graph) : [];
  let axisSvg = ticks.map((t) =>
    `<text x="${t.x.toFixed(1)}" y="${(maxY - 14).toFixed(1)}">${t.label}</text>`).join("");
  if (ticks.length > 1) {
    const x0 = ticks[0].x - 24, x1 = ticks[ticks.length - 1].x + 24, y = (maxY - 31).toFixed(1);
    axisSvg = `<line x1="${x0.toFixed(1)}" x2="${x1.toFixed(1)}" y1="${y}" y2="${y}" stroke="${ink}" stroke-opacity="0.35"/>` +
      `<text x="${x1.toFixed(1)}" y="${(maxY - 37).toFixed(1)}" text-anchor="end" font-size="9" letter-spacing="1">YEAR PUBLISHED →</text>` + axisSvg;
  }

  const title = graph.meta.title ?? "Research network";
  const font = `system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="rg-title rg-desc">
<title id="rg-title">${esc(title)}</title>
<desc id="rg-desc">${esc(summary(graph))}</desc>
<defs><radialGradient id="rg-halo"><stop offset="0" stop-color="${pal.self}" stop-opacity="0.38"/><stop offset="1" stop-color="${pal.self}" stop-opacity="0"/></radialGradient></defs>
${opts.background ? `<rect x="${minX}" y="${minY}" width="${W}" height="${H}" fill="${surface}"/>` : ""}
${opts.title ? `<text x="${minX + 28}" y="${minY + 38}" font-family="'Iowan Old Style', Charter, Palatino, Georgia, serif" font-size="22" font-weight="600" fill="${ink}">${esc(title)}</text>` : ""}
<g font-family="${font}" font-size="11" text-anchor="middle" fill="${ink}" fill-opacity="0.5" letter-spacing="0.5">${axisSvg}</g>
<g fill="none" stroke="${ink}" stroke-opacity="0.16" stroke-width="1">${edgeSvg}</g>
<g>${nodeSvg}</g>
<g font-family="${font}" font-size="12" font-weight="500" text-anchor="middle" fill="${ink}" paint-order="stroke" stroke="${surface}" stroke-width="3.5" stroke-linejoin="round">${labelSvg}</g>
</svg>
`;
}

/** A gentle curve between two points; curvature is deterministic. */
export function arc(x1: number, y1: number, x2: number, y2: number): string {
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  const dx = x2 - x1, dy = y2 - y1;
  const k = 0.12;
  return `M${x1},${y1}Q${round(mx - dy * k)},${round(my + dx * k)} ${x2},${y2}`;
}

export function summary(graph: Graph): string {
  const counts = new Map<string, number>();
  for (const n of graph.nodes) counts.set(n.type, (counts.get(n.type) ?? 0) + 1);
  const plural: Record<string, string> = { author: "authors", paper: "papers", conference: "conferences", journal: "journals" };
  const parts = [...counts].map(([t, c]) => `${c} ${c === 1 ? t : plural[t] ?? `${t}s`}`);
  return `Network of ${parts.join(", ")}, linked by authorship and publication venue.`;
}

const round = (v: number) => Math.round(v * 10) / 10;
function stripUndef<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "")) as Partial<T>;
}
