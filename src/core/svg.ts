/** Render a laid-out graph as a static, self-contained SVG (for homepages, print, social cards). */
import { nodeRadius, placeLabels, yearTicks } from "./layout.js";
import type { Graph } from "./schema.js";
import { SELF_RING, shapePath, styleFor } from "./style.js";

export interface SvgOptions {
  width?: number;
  height?: number;
  theme?: "light" | "dark";
  /** Label the self node and the N most connected other nodes. */
  labels?: number;
}

export function renderSvg(graph: Graph, opts: SvgOptions = {}): string {
  const W = opts.width ?? 1000, H = opts.height ?? 640;
  const theme = opts.theme ?? "light";
  const ink = theme === "dark" ? "#efefef" : "#1f1f1f";
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const degree = new Map<string, number>();
  for (const e of graph.edges) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

  const edgeSvg = graph.edges.map((e) => {
    const a = byId.get(e.source), b = byId.get(e.target);
    if (!a || !b || a.x === undefined || b.x === undefined) return "";
    const dash = e.attrs?.form === "abstract" ? ' stroke-dasharray="3 3"' : "";
    const vt = b.type === "conference" || b.type === "journal" ? styleFor(b.type) : undefined;
    const tint = vt ? ` stroke="${theme === "dark" ? vt.dark : vt.light}" stroke-opacity="0.4"` : "";
    return `<path d="${arc(a.x, a.y!, b.x, b.y!)}"${dash}${tint}/>`;
  }).join("");

  const others = graph.nodes.filter((n) => n.type !== "paper").length;
  const nLabels = opts.labels ?? (others <= 24 ? others : 10);
  const ranked = graph.nodes.filter((n) => n.type !== "paper" && n.x !== undefined)
    .sort((a, b) => (b.id === graph.meta.self ? 1 : 0) - (a.id === graph.meta.self ? 1 : 0) ||
      (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0))
    .slice(0, nLabels);
  const labelled = placeLabels(ranked.map((n) => ({
    id: n.id, x: n.x!, y: n.y! - nodeRadius(n.type, degree.get(n.id) ?? 0) - 6, text: n.label,
  })), 12);

  const nodeSvg = graph.nodes.map((n) => {
    if (n.x === undefined) return "";
    const st = styleFor(n.type);
    const r = nodeRadius(n.type, degree.get(n.id) ?? 0);
    const color = theme === "dark" ? st.dark : st.light;
    const self = graph.meta.self === n.id
      ? `<circle r="${r * 3.2}" fill="url(#rg-halo)"/><circle r="${r + 4}" fill="none" stroke="${theme === "dark" ? SELF_RING.dark : SELF_RING.light}" stroke-width="2"/>` : "";
    return `<g transform="translate(${n.x},${n.y})"><title>${esc(st.label)}: ${esc(n.label)}</title>${self}<path d="${shapePath(n.type, r)}" fill="${color}" stroke="${theme === "dark" ? "#191919" : "#ffffff"}" stroke-width="1.5"/></g>`;
  }).join("");

  const labelSvg = graph.nodes.filter((n) => labelled.has(n.id) && n.x !== undefined).map((n) => {
    const r = nodeRadius(n.type, degree.get(n.id) ?? 0);
    return `<text x="${n.x}" y="${n.y! - r - 6}">${esc(n.label)}</text>`;
  }).join("");

  const title = graph.meta.title ?? "Research network";
  const maxY = Math.max(...graph.nodes.map((n) => n.y ?? 0));
  const axisY = Math.min(H - 8, maxY + 34);
  const axisSvg = yearTicks(graph.nodes).map((t) =>
    `<text x="${t.x.toFixed(1)}" y="${axisY.toFixed(1)}">${t.year}</text>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="rg-title rg-desc">
<title id="rg-title">${esc(title)}</title>
<desc id="rg-desc">${esc(summary(graph))}</desc>
<defs><radialGradient id="rg-halo"><stop offset="0" stop-color="${theme === "dark" ? SELF_RING.dark : SELF_RING.light}" stop-opacity="0.38"/><stop offset="1" stop-color="${theme === "dark" ? SELF_RING.dark : SELF_RING.light}" stop-opacity="0"/></radialGradient></defs>
<g font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="11" text-anchor="middle" fill="${ink}" fill-opacity="0.5" letter-spacing="0.5">${axisSvg}</g>
<g fill="none" stroke="${ink}" stroke-opacity="0.16" stroke-width="1">${edgeSvg}</g>
<g>${nodeSvg}</g>
<g font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="12" text-anchor="middle" fill="${ink}" paint-order="stroke" stroke="${theme === "dark" ? "#191919" : "#ffffff"}" stroke-width="3" stroke-linejoin="round">${labelSvg}</g>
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
  const parts = [...counts].map(([t, c]) => `${c} ${c === 1 ? styleFor(t).label : styleFor(t).plural}`.toLowerCase());
  return `Network of ${parts.join(", ")}, linked by authorship and publication venue.`;
}

const round = (v: number) => Math.round(v * 10) / 10;
