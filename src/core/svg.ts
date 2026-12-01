/** Render a laid-out graph as a static, self-contained SVG (homepages, slides, CVs, print). */
import { nodeRadius, placeLabels, axisTicks } from "./layout.js";
import { insights, type Highlight } from "./stats.js";
import type { Graph } from "./schema.js";
import { PALETTES, initials, initialsSet, isInformal, shapePath, type PaletteColors } from "./style.js";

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
  /** Label font size in graph units (default 12). */
  labelSize?: number;
}

const FONT = `system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;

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
    const tint = venue ? ` stroke="${color(b.type)}" stroke-opacity="0.42"`
      : b.type === "topic" ? ` stroke="${color(b.type)}" stroke-opacity="0.4" stroke-dasharray="1 3" stroke-linecap="round"` : "";
    return `<path d="${arc(a.x!, a.y!, b.x!, b.y!)}"${dash}${tint}/>`;
  }).join("");

  const others = nodes.filter((n) => n.type !== "paper");
  const nLabels = opts.labels ?? (others.length <= 40 ? others.length : 16);
  const ranked = others
    .sort((a, b) => (b.id === graph.meta.self ? 1 : 0) - (a.id === graph.meta.self ? 1 : 0) ||
      Number(a.type === "topic") - Number(b.type === "topic") || (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0))
    .slice(0, nLabels);
  const fs = opts.labelSize ?? 12;
  const labelled = placeLabels(ranked.map((n) => ({
    id: n.id, x: n.x!, y: n.y! - nodeRadius(n.type, degree.get(n.id) ?? 0) - fs / 2,
    below: n.y! + nodeRadius(n.type, degree.get(n.id) ?? 0) + fs * 1.5, text: shortLabel(n.label),
  })), fs, others.filter((n) => n.type === "author" || n.id === graph.meta.self).map((n) => ({ id: n.id, x: n.x!, y: n.y!, r: nodeRadius(n.type, degree.get(n.id) ?? 0) })).filter((o) => o.r >= 9));

  const order = (t: string) => (t === "paper" ? 0 : 1);
  const withInitials = initialsSet(nodes, (n) => nodeRadius(n.type, degree.get(n.id) ?? 0));
  const nodeSvg = [...nodes].sort((a, b) => order(a.type) - order(b.type)).map((n) => {
    const r = nodeRadius(n.type, degree.get(n.id) ?? 0);
    const self = graph.meta.self === n.id
      ? `<circle r="${r * 3.2}" fill="url(#rg-halo)"/><circle r="${r + 4}" fill="none" stroke="${pal.self}" stroke-width="2"/>`
      : n.attrs.member === true ? `<circle r="${r + 4}" fill="none" stroke="${pal.self}" stroke-width="2"/>` : "";
    const c = color(n.type);
    const shape = n.type === "paper" && isInformal(n.attrs)
      ? `<path d="${shapePath(n.type, r)}" fill="${surface}" stroke="${c}" stroke-width="1.6"/>`
      : `<path d="${shapePath(n.type, r)}" fill="${c}" stroke="${surface}" stroke-width="1.5"/>`;
    const ini = withInitials.has(n.id) ? initials(n.label) : "";
    const iniSvg = ini ? `<text y="${(r * 0.03).toFixed(2)}" font-size="${(r * (ini.length > 1 ? 0.74 : 0.9)).toFixed(1)}" font-family="${FONT}" font-weight="650" fill="${surface}" text-anchor="middle" dominant-baseline="central" stroke="none">${esc(ini)}</text>` : "";
    return `<g transform="translate(${n.x},${n.y})"><title>${esc(n.label)}</title>${self}${shape}${iniSvg}</g>`;
  }).join("");

  const labelSvg = nodes.filter((n) => labelled.has(n.id)).map((n) => {
    const r = nodeRadius(n.type, degree.get(n.id) ?? 0);
    const w = n.id === graph.meta.self ? ' font-weight="700"' : "";
    return `<text x="${n.x}" y="${labelled.get(n.id) ?? n.y! - r - fs / 2}"${w}>${esc(shortLabel(n.label))}</text>`;
  }).join("");

  const ticks = opts.axis ? axisTicks({ ...graph, nodes: graph.nodes.map((n) => ({ ...n, tx: undefined })) }) : [];
  let axisSvg = ticks.map((t) =>
    `<text x="${t.x.toFixed(1)}" y="${(maxY - 14).toFixed(1)}">${t.label}</text>`).join("");
  if (ticks.length > 1) {
    const x0 = ticks[0].x - 24, x1 = ticks[ticks.length - 1].x + 24, y = (maxY - 31).toFixed(1);
    axisSvg = `<line x1="${x0.toFixed(1)}" x2="${x1.toFixed(1)}" y1="${y}" y2="${y}" stroke="${ink}" stroke-opacity="0.35"/>` +
      `<text x="${x1.toFixed(1)}" y="${(maxY - 37).toFixed(1)}" text-anchor="end" font-size="9" letter-spacing="1">YEAR PUBLISHED →</text>` + axisSvg;
  }

  const title = graph.meta.title ?? "Research network";
  const font = FONT;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="rg-title rg-desc">
<title id="rg-title">${esc(title)}</title>
<desc id="rg-desc">${esc(summary(graph))}</desc>
<defs><radialGradient id="rg-halo"><stop offset="0" stop-color="${pal.self}" stop-opacity="0.38"/><stop offset="1" stop-color="${pal.self}" stop-opacity="0"/></radialGradient></defs>
${opts.background ? `<rect x="${minX}" y="${minY}" width="${W}" height="${H}" fill="${surface}"/>` : ""}
${opts.title ? `<text x="${minX + 28}" y="${minY + 38}" font-family="'Iowan Old Style', Charter, Palatino, Georgia, serif" font-size="22" font-weight="600" fill="${ink}">${esc(title)}</text>` : ""}
<g font-family="${font}" font-size="11" text-anchor="middle" fill="${ink}" fill-opacity="0.5" letter-spacing="0.5">${axisSvg}</g>
<g fill="none" stroke="${ink}" stroke-opacity="0.16" stroke-width="1">${edgeSvg}</g>
<g>${nodeSvg}</g>
<g font-family="${font}" font-size="${fs}" font-weight="500" text-anchor="middle" fill="${ink}" paint-order="stroke" stroke="${surface}" stroke-width="${(fs * 0.3).toFixed(1)}" stroke-linejoin="round">${labelSvg}</g>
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
const shortLabel = (t: string) => (t.length > 32 ? t.slice(0, 30).trimEnd() + "…" : t);
function stripUndef<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "")) as Partial<T>;
}

/**
 * A 1200×630 card for sharing on X, LinkedIn or Mastodon: title and numbers
 * on the left, the graph on the right, a small credit at the bottom.
 */
export function renderShareCard(graph: Graph, opts: SvgOptions = {}): string {
  const theme = opts.theme ?? "light";
  const surface = opts.colors?.surface ?? (theme === "dark" ? "#141416" : "#fcfbf8");
  const ink = opts.colors?.ink ?? (theme === "dark" ? "#eeeef0" : "#1d1d1f");
  const W = 1200, H = 630;
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  // Render once to learn the graph's size, then again with labels that read at ~17px on the card.
  const base = { ...opts, title: false, background: false, axis: false, labels: opts.labels ?? 8 };
  const topicIds = new Set(graph.nodes.filter((n) => n.type === "topic").map((n) => n.id));
  const picture: Graph = topicIds.size ? { ...graph, nodes: graph.nodes.filter((n) => !topicIds.has(n.id)), edges: graph.edges.filter((e) => !topicIds.has(e.source) && !topicIds.has(e.target)) } : graph;
  const vb = renderSvg(picture, base).match(/viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/);
  const k = vb ? Math.min(700 / Number(vb[1]), 550 / Number(vb[2])) : 0.6;
  const inner = renderSvg(picture, { ...base, labelSize: 17 / k })
    .replace(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"([^>]*?) width="[\d.]+" height="[\d.]+"/, `<svg x="450" y="40" width="700" height="550" preserveAspectRatio="xMidYMid meet"$1`);
  const papers = graph.nodes.filter((n) => n.type === "paper");
  const people = graph.nodes.filter((n) => n.type === "author").length - (graph.meta.self ? 1 : 0);
  const venues = graph.nodes.filter((n) => n.type === "conference" || n.type === "journal").length;
  const years = papers.map((p) => p.attrs.year).filter((y): y is number => typeof y === "number");
  const span = years.length ? (Math.min(...years) === Math.max(...years) ? `${years[0]}` : `${Math.min(...years)}–${Math.max(...years)}`) : "";
  // Wrap the title by words, at most three lines.
  const words = (graph.meta.title ?? "Research network").split(/\s+/);
  const lines: string[] = [];
  for (const w of words) {
    const last = lines[lines.length - 1];
    if (last !== undefined && (last + " " + w).length <= 20) lines[lines.length - 1] = last + " " + w;
    else lines.push(w);
  }
  if (lines.length > 3) { lines.length = 3; lines[2] = lines[2].replace(/\s*\S*$/, "") + "…"; }
  const stats: [string, string][] = [
    [String(papers.length), "papers"],
    [String(people), graph.meta.self ? "collaborators" : "people"],
    [String(venues), "venues"],
  ];
  const font = FONT;
  const serif = `'Iowan Old Style', Charter, Palatino, Georgia, serif`;
  const titleSvg = lines.map((l, i) => `<text x="64" y="${104 + i * 48}" font-family="${serif}" font-size="42" font-weight="600" fill="${ink}">${esc(l)}</text>`).join("");
  let y = 104 + (lines.length - 1) * 48 + 62;
  const statSvg = stats.map(([n, l], i) =>
    `<text x="${64 + i * 124}" y="${y}" font-family="${font}" fill="${ink}" font-size="30" font-weight="700">${n}</text>` +
    `<text x="${64 + i * 124}" y="${y + 24}" font-family="${font}" fill="${ink}" fill-opacity="0.6" font-size="16">${l}</text>`).join("");
  y += 74;

  // Highlights, counted from the graph (ties are shown as ties).
  const ins = insights(graph);
  const clip = (t: string, n = 30) => (t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t);
  const names = (h: Highlight[]) => clip(h.length > 2 ? `${h[0].label}, ${h[1].label} +${h.length - 2}` : h.map((x) => x.label).join(" & "), 34);
  const rows: [string, string][] = [];
  if (ins.topCollaborators.length) rows.push([ins.topCollaborators.length > 1 ? "Most frequent coauthors" : "Most frequent coauthor", `${names(ins.topCollaborators)} · ${ins.topCollaborators[0].count}`]);
  if (ins.topVenues.length) rows.push([ins.topVenues.length > 1 ? "Top venues" : "Top venue", `${names(ins.topVenues)} · ${ins.topVenues[0].count}`]);
  if (ins.topTopics.length && rows.length < 3) rows.push(["Top topic", `${clip(ins.topTopics[0].label)} · ${ins.topTopics[0].count}`]);
  const room = Math.max(0, Math.floor((H - 150 - y) / 50));
  const hlSvg = rows.slice(0, room).map(([k, v], i) =>
    `<text x="64" y="${y + i * 50}" font-family="${font}" fill="${ink}" fill-opacity="0.55" font-size="13" font-weight="600" letter-spacing="1">${esc(k.toUpperCase())}</text>` +
    `<text x="64" y="${y + i * 50 + 24}" font-family="${font}" fill="${ink}" font-size="19" font-weight="500">${esc(v)}</text>`).join("");

  // Papers per year.
  let barsSvg = "";
  if (ins.perYear.length > 1) {
    const bx = 64, bw = 340, bh = 40, by = H - 120;
    const max = Math.max(...ins.perYear.map((p) => p[1]));
    const n = ins.perYear.length, gap = n > 30 ? 1 : 2, w = Math.max(1.5, (bw - gap * (n - 1)) / n);
    barsSvg = ins.perYear.map(([, c], i) => {
      const h = c ? Math.max(2, (c / max) * bh) : 1;
      return `<rect x="${(bx + i * (w + gap)).toFixed(1)}" y="${(by + bh - h).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="1" fill="${ink}" fill-opacity="${c ? 0.7 : 0.15}"/>`;
    }).join("") +
      `<text x="${bx}" y="${by + bh + 20}" font-family="${font}" font-size="13" fill="${ink}" fill-opacity="0.55">${ins.perYear[0][0]}</text>` +
      `<text x="${bx + bw}" y="${by + bh + 20}" font-family="${font}" font-size="13" fill="${ink}" fill-opacity="0.55" text-anchor="end">${ins.perYear[n - 1][0]}</text>` +
      `<text x="${bx + bw / 2}" y="${by + bh + 20}" font-family="${font}" font-size="13" fill="${ink}" fill-opacity="0.55" text-anchor="middle">papers per year</text>`;
  } else if (span) {
    barsSvg = `<text x="64" y="${H - 90}" font-family="${font}" font-size="18" fill="${ink}" fill-opacity="0.6">${span}</text>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<rect width="${W}" height="${H}" fill="${surface}"/>
${titleSvg}
${statSvg}
${hlSvg}
${barsSvg}
<text x="64" y="${H - 30}" font-family="${font}" font-size="15" fill="${ink}" fill-opacity="0.55">Made with <tspan font-weight="700">scholarnet</tspan></text>
${inner}
</svg>`;
}
