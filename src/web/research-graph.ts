/**
 * <research-graph>: an embeddable, framework-free view of a scholarnet graph.
 *
 *   <script type="module" src="research-graph.js"></script>
 *   <research-graph src="graph.json"></research-graph>
 *   <research-graph src="graph.home.json" view="compact" full-view-href="/research"></research-graph>
 *
 * Attributes
 *   src             URL of a graph JSON file (or put JSON in a child <script type="application/json">)
 *   view            "full" (default): header, graph, searchable list. "compact": graph only, list on demand.
 *   theme           "auto" (default), "light" or "dark"
 *   header          "none" hides the title and summary line in the full view
 *   labels          how many of the most connected people and venues to label
 *   full-view-href  compact view only: link to the page with the full graph
 *   palette         "default", "sunset", "forest" or "mono"
 *   transparent     no background, so the host page shows through
 *   list            "closed" starts with the side list hidden (a visitor's own choice is remembered)
 *   layout          "network" (default) or "timeline" (papers placed by year)
 *   axis            "none" hides the year axis in the timeline layout
 *   credit          "none" hides the small "Made with scholarnet" link
 *
 * Clicking a node (or choosing it in the list) opens a card with its details,
 * connections and outbound link. The list is the keyboard-accessible way in.
 */
import { select, type Selection } from "d3-selection";
import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from "d3-zoom";
import { axisTicks, layoutGraph, nodeRadius, placeLabels, type AxisTick } from "../core/layout.js";
import type { Graph, GraphEdge, GraphNode } from "../core/schema.js";
import { PALETTES, SELF_RING, TYPE_STYLES, initials, initialsSet, isInformal, shapePath, styleFor, type PaletteColors } from "../core/style.js";
import { arc, renderShareCard, renderSvg, summary } from "../core/svg.js";

interface ViewNode extends GraphNode {
  x: number;
  y: number;
  /** Force-layout position, kept so the layout can be switched back. */
  nx: number;
  ny: number;
  degree: number;
  r: number;
}

interface Link { node: ViewNode; edge: GraphEdge }

const CORE_TYPES = ["author", "paper", "conference", "journal"];
const typeRank = (t: string) => (CORE_TYPES.indexOf(t) + 99) % 99;

const LIGHT = {
  "--rg-surface": "#fcfbf8",
  "--rg-surface-2": "#f4f2ec",
  "--rg-card": "#ffffff",
  "--rg-ink": "#1d1d1f",
  "--rg-ink-2": "#6b6b70",
  "--rg-line": "rgba(29, 29, 31, 0.13)",
  "--rg-line-strong": "rgba(29, 29, 31, 0.5)",
  "--rg-dot": "rgba(29, 29, 31, 0.07)",
  "--rg-focus": "#257de0",
  "--rg-shadow": "0 18px 50px -12px rgba(25, 25, 45, 0.28), 0 2px 6px rgba(25, 25, 45, 0.06)",
  "--rg-other": "#8a8a8a",
};
const DARK = {
  "--rg-surface": "#111318",
  "--rg-surface-2": "#181b21",
  "--rg-card": "#1c1f26",
  "--rg-ink": "#eeeef0",
  "--rg-ink-2": "#9a9aa3",
  "--rg-line": "rgba(238, 238, 240, 0.12)",
  "--rg-line-strong": "rgba(238, 238, 240, 0.55)",
  "--rg-dot": "rgba(238, 238, 240, 0.06)",
  "--rg-focus": "#338ced",
  "--rg-shadow": "0 18px 50px -12px rgba(0, 0, 0, 0.7), 0 2px 6px rgba(0, 0, 0, 0.3)",
  "--rg-other": "#9c9c9c",
};
const vars = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `${k}: ${v};`).join(" ");
const paletteVars = (p: PaletteColors) =>
  `${TYPE_STYLES.author.cssVar}: ${p.author}; ${TYPE_STYLES.paper.cssVar}: ${p.paper}; ` +
  `${TYPE_STYLES.conference.cssVar}: ${p.conference}; ${TYPE_STYLES.journal.cssVar}: ${p.journal}; ` +
  `${TYPE_STYLES.topic.cssVar}: ${p.topic}; ${SELF_RING.cssVar}: ${p.self};`;
const typeVars = (mode: "light" | "dark") => paletteVars(PALETTES.default[mode]);
/** Palette presets: light rules, then dark rules (explicit and system), so dark wins when both apply. */
const paletteCss = () => Object.entries(PALETTES).filter(([k]) => k !== "default").map(([k, p]) =>
  `:host([palette="${k}"]) { ${paletteVars(p.light)} }
:host([palette="${k}"][theme="dark"]) { ${paletteVars(p.dark)} }
@media (prefers-color-scheme: dark) { :host([palette="${k}"]:not([theme="light"])) { ${paletteVars(p.dark)} } }`).join("\n");

const CSS = /* css */ `
:host {
  ${vars(LIGHT)} ${typeVars("light")}
  --rg-font: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif;
  --rg-font-display: "Iowan Old Style", "Charter", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif;
  --rg-radius: 16px;
  --rg-height: 600px;
  display: block;
  color: var(--rg-ink);
  font: 14px/1.5 var(--rg-font);
  -webkit-font-smoothing: antialiased;
}
:host([theme="dark"]) { ${vars(DARK)} ${typeVars("dark")} }
@media (prefers-color-scheme: dark) { :host(:not([theme="light"])) { ${vars(DARK)} ${typeVars("dark")} } }
:host([view="compact"]) { --rg-height: 420px; }
${paletteCss()}
:host([transparent]) .rg { background: transparent; }
:host([transparent]) .stage { background-image: none; }
:host([transparent]) .side { background: transparent; }

* { box-sizing: border-box; }
button { font: inherit; color: inherit; }
.rg { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) 300px; grid-template-rows: auto auto 1fr;
  background: var(--rg-surface); border-radius: var(--rg-radius); overflow: hidden; height: var(--rg-height); isolation: isolate; }
:host([view="compact"]) .rg { grid-template-columns: minmax(0, 1fr); }
:host([view="compact"]) .rg.list-open { grid-template-columns: minmax(0, 1fr) 280px; }
.rg.list-closed { grid-template-columns: minmax(0, 1fr); }
.rg.list-closed .side { display: none; }

/* ---------- header ---------- */
header { grid-column: 1; padding: 20px 24px 6px; display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 18px; }
header h2 { margin: 0; font: 600 22px/1.2 var(--rg-font-display); letter-spacing: -0.01em; }
.stats { display: flex; flex-wrap: wrap; gap: 4px 14px; color: var(--rg-ink-2); font-size: 13px; font-variant-numeric: tabular-nums; }
.stats b { color: var(--rg-ink); font-weight: 600; }
:host([view="compact"]) header, :host([header="none"]) header { display: none; }

/* ---------- stage ---------- */
.stage { position: relative; grid-column: 1; grid-row: 3; min-height: 0; overflow: hidden;
  background-image: radial-gradient(var(--rg-dot) 1px, transparent 1.2px); background-size: 22px 22px; }
:host([view="compact"]) .stage { grid-row: 1 / span 3; }
svg.graph { position: absolute; inset: 0; width: 100%; height: 100%; display: block; cursor: grab; touch-action: none; }
svg.graph:active { cursor: grabbing; }
:host([view="compact"]) svg.graph { cursor: default; }

.edges path { fill: none; stroke: var(--rg-line); stroke-width: 1; vector-effect: non-scaling-stroke; transition: stroke 220ms, stroke-opacity 220ms, stroke-width 220ms; }
.edges path.to-conference { stroke: color-mix(in srgb, var(--rg-conference) 38%, transparent); }
.edges path.to-journal { stroke: color-mix(in srgb, var(--rg-journal) 42%, transparent); }
.edges path.to-topic { stroke: color-mix(in srgb, var(--rg-topic) 40%, transparent); stroke-dasharray: 1 3; stroke-linecap: round; }
.edges path.abstract { stroke-dasharray: 3 3; }
.nodes g.node { cursor: pointer; transition: opacity 260ms ease; }
.nodes .shape { stroke: var(--rg-surface); stroke-width: 1.5; transform-box: fill-box; transform-origin: center;
  transition: transform 200ms cubic-bezier(.3,1.6,.6,1), stroke 200ms; }
.nodes g.node:hover .shape, .nodes g.node.sel .shape { transform: scale(1.3); }
.nodes g.node:hover .shape, .nodes g.node.near .shape, .nodes g.node.sel .shape { filter: drop-shadow(0 0 5px color-mix(in srgb, currentColor 55%, transparent)); }
.nodes g.node.sel .shape { stroke: var(--rg-ink); stroke-width: 1.5; }
.nodes .shape.outline { fill: var(--rg-surface); stroke: currentColor; stroke-width: 1.6; }
.nodes .ini { fill: var(--rg-surface); font: 650 10px/1 var(--rg-font); text-anchor: middle; dominant-baseline: central; pointer-events: none;
  letter-spacing: .02em; transform-box: fill-box; transform-origin: center; transition: transform 200ms cubic-bezier(.3,1.6,.6,1); }
.nodes g.node:hover .ini, .nodes g.node.sel .ini { transform: scale(1.3); }
.nodes .hit { fill: transparent; }
.nodes .ring { fill: none; stroke: var(${SELF_RING.cssVar}); stroke-width: 2; }
.nodes .halo { fill: url(#rg-halo); animation: breathe 4.5s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
@keyframes breathe { 0%, 100% { opacity: .55; transform: scale(.92); } 50% { opacity: 1; transform: scale(1.05); } }
.labels text { font-size: calc(11.5px * var(--s, 1)); font-weight: 500; fill: var(--rg-ink); paint-order: stroke;
  stroke: var(--rg-surface); stroke-width: calc(3.5px * var(--s, 1)); stroke-linejoin: round; text-anchor: middle;
  pointer-events: none; transition: opacity 220ms; }
.labels text.self { font-weight: 700; }
.labels text.minor { fill: var(--rg-ink-2); font-weight: 400; font-size: calc(10.5px * var(--s, 1)); opacity: 0; }
svg:not(.focus) .labels text.crowded { opacity: 0; }
svg.narrow:not(.focus) .labels text.always:not(.key) { opacity: 0; }
.axis text { font-size: calc(11px * var(--s, 1)); fill: var(--rg-ink-2); text-anchor: middle; font-variant-numeric: tabular-nums; letter-spacing: .04em; }
.axis line { stroke: var(--rg-line); stroke-width: 1; vector-effect: non-scaling-stroke; }

.focus .nodes g.node { opacity: 0.12; }
.focus .nodes g.node.near, .focus .nodes g.node.sel { opacity: 1; }
.focus .edges path { stroke-opacity: 0.22; }
.focus .edges path.near { stroke: var(--rg-line-strong); stroke-opacity: 1; stroke-width: 1.5; }
.focus .edges path.near.to-conference { stroke: var(--rg-conference); }
.focus .edges path.near.to-journal { stroke: var(--rg-journal); }
.focus .edges path.near.to-topic { stroke: var(--rg-topic); }
.focus .labels text { opacity: 0; }
.focus .labels text.near, .focus .labels text.sel { opacity: 1; }
.focus .halo { opacity: 0.2; animation: none; }

/* ---------- overlay controls ---------- */
.bar { grid-column: 1; grid-row: 2; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 20px; padding: 2px 16px 10px 24px; }
:host([view="compact"]) .bar { display: none; }
.legend { display: flex; flex-wrap: wrap; gap: 6px; }
.side-tab { position: absolute; top: 50%; right: 300px; z-index: 3; width: 22px; height: 52px; margin-top: -26px; padding: 0;
  display: grid; place-items: center; cursor: pointer; color: var(--rg-ink-2);
  background: color-mix(in srgb, var(--rg-surface-2) 55%, var(--rg-surface)); border: 1px solid var(--rg-line); border-right: 0;
  border-radius: 10px 0 0 10px; transition: color 150ms, right 200ms ease; }
.side-tab:hover { color: var(--rg-ink); }
.side-tab:focus-visible { outline-offset: -3px; }
.rg.list-closed .side-tab { width: 26px; box-shadow: -2px 0 8px rgb(0 0 0 / .06); }
.side-tab svg { transition: transform 200ms ease; }
.rg.list-closed .side-tab { right: 0; }
.rg.list-closed .side-tab svg { transform: rotate(180deg); }
.period { display: inline-flex; align-items: center; gap: 6px; padding: 4px 11px; border-radius: 999px; font-size: 12.5px; cursor: pointer;
  border: 1px solid var(--rg-focus); background: color-mix(in srgb, var(--rg-focus) 12%, var(--rg-card)); color: var(--rg-ink); }
.period[hidden] { display: none; }
.axis .guide { stroke: var(--rg-line); stroke-dasharray: 2 4; vector-effect: non-scaling-stroke; }
.axis .strip { fill: transparent; cursor: col-resize; }
.axis .brush { fill: color-mix(in srgb, var(--rg-focus) 14%, transparent); stroke: var(--rg-focus); stroke-width: 1; vector-effect: non-scaling-stroke; pointer-events: none; }
.axis text.tick { cursor: zoom-in; }
.axis text.tick:hover, .axis text.tick:focus-visible { fill: var(--rg-ink); }
.axis text.tick:focus-visible { outline: none; text-decoration: underline; }
.axis .base { stroke: var(--rg-line-strong); stroke-opacity: .5; }
.axis text.name { text-anchor: end; font-size: calc(10px * var(--s, 1)); letter-spacing: .06em; text-transform: uppercase; }
:host([axis="none"]) .axis { display: none; }
.chip { display: inline-flex; align-items: center; gap: 7px; padding: 4px 11px 4px 9px; border-radius: 999px;
  border: 1px solid var(--rg-line); background: color-mix(in srgb, var(--rg-surface) 85%, transparent); backdrop-filter: blur(6px);
  font-size: 12.5px; cursor: pointer; transition: background 150ms, border-color 150ms, opacity 150ms; }
.chip:hover { border-color: var(--rg-line-strong); }
.chip .n { color: var(--rg-ink-2); font-variant-numeric: tabular-nums; }
.chip[aria-pressed="false"] { opacity: .5; }
.chip[aria-pressed="false"] .sw { filter: grayscale(1); }
.tools { position: absolute; right: 14px; bottom: 14px; display: flex; flex-direction: column; gap: 6px; z-index: 2; }
.tools button { width: 34px; height: 34px; border-radius: 10px; border: 1px solid var(--rg-line); cursor: pointer;
  background: color-mix(in srgb, var(--rg-surface) 85%, transparent); backdrop-filter: blur(6px); font-size: 16px; line-height: 1; }
.tools button:hover { border-color: var(--rg-line-strong); }
:host([view="compact"]) .tools { display: none; }
.caption { position: absolute; left: 16px; bottom: 14px; display: flex; gap: 16px; align-items: center; font-size: 13px; z-index: 2; }
.caption a, .caption button { color: var(--rg-ink); background: none; border: 0; padding: 0; cursor: pointer;
  text-decoration: underline; text-decoration-color: var(--rg-line-strong); text-underline-offset: 4px; }
.caption a:hover, .caption button:hover { text-decoration-color: currentColor; }
.hint { position: absolute; right: 16px; bottom: 16px; font-size: 12px; color: var(--rg-ink-2); z-index: 1; pointer-events: none; }
:host(:not([view="compact"])) .hint { display: none; }
@media (max-width: 560px) { .hint { display: none; } }
.credit { position: absolute; left: 16px; bottom: 12px; z-index: 2; font-size: 12px; color: var(--rg-ink-2); text-decoration: none;
  padding: 3px 9px; border-radius: 999px; border: 1px solid var(--rg-line); background: color-mix(in srgb, var(--rg-surface) 85%, transparent);
  backdrop-filter: blur(6px); transition: color 150ms, border-color 150ms; }
.credit b { font-weight: 600; }
.credit:hover, .credit:focus-visible { color: var(--rg-ink); border-color: var(--rg-line-strong); }
:host([view="compact"]) .credit { left: auto; right: 16px; bottom: auto; top: 10px; }
.stage.timeline .credit { bottom: 54px; }
.tip { position: absolute; pointer-events: none; background: var(--rg-ink); color: var(--rg-surface); padding: 5px 9px;
  border-radius: 8px; font-size: 12px; max-width: 280px; transform: translate(-50%, calc(-100% - 14px)); opacity: 0;
  transition: opacity 120ms; z-index: 4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tip.show { opacity: 1; }
.tip .t { opacity: .7; margin-left: 6px; }

/* ---------- card ---------- */
.card { position: absolute; z-index: 5; width: min(360px, calc(100% - 24px)); max-height: calc(100% - 24px); overflow: auto;
  background: var(--rg-card); color: var(--rg-ink); border: 1px solid var(--rg-line); border-radius: 14px; box-shadow: var(--rg-shadow);
  padding: 18px 18px 16px; opacity: 0; transform: translateY(6px) scale(.98); pointer-events: none;
  transition: opacity 180ms ease, transform 220ms cubic-bezier(.2,.9,.3,1.2); overscroll-behavior: contain; }
.card.open { opacity: 1; transform: none; pointer-events: auto; }
.card.sheet { left: 8px !important; right: 8px; top: auto !important; bottom: 8px; width: auto; max-height: 62%; }
.card:focus { outline: none; }
.card .x { position: absolute; top: 10px; right: 10px; width: 28px; height: 28px; border-radius: 8px; border: 0; background: none;
  color: var(--rg-ink-2); cursor: pointer; font-size: 18px; line-height: 1; }
.card .x:hover { background: var(--rg-surface-2); color: var(--rg-ink); }
.badge { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; letter-spacing: .06em; text-transform: uppercase;
  color: var(--rg-ink-2); font-weight: 600; }
.card h3 { margin: 6px 28px 6px 0; font: 600 19px/1.28 var(--rg-font-display); letter-spacing: -0.005em; }
.card h3:focus { outline: none; }
.card .sub { color: var(--rg-ink-2); font-size: 13px; margin: 0 0 10px; }
.card .facts { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 13px; color: var(--rg-ink-2); margin: 0 0 12px; font-variant-numeric: tabular-nums; }
.card .facts b { color: var(--rg-ink); font-weight: 600; }
.card h4 { margin: 14px 0 6px; font-size: 11.5px; letter-spacing: .06em; text-transform: uppercase; color: var(--rg-ink-2); font-weight: 600; }
.people { display: flex; flex-wrap: wrap; gap: 6px; }
.person { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px 3px 7px; border-radius: 999px; border: 1px solid var(--rg-line);
  background: none; cursor: pointer; font-size: 13px; transition: border-color 150ms, background 150ms; }
.person:hover { border-color: var(--rg-line-strong); background: var(--rg-surface-2); }
.person.me { font-weight: 650; border-color: color-mix(in srgb, var(--rg-self) 70%, transparent); }
.person .k { color: var(--rg-ink-2); font-size: 12px; font-variant-numeric: tabular-nums; }
.etal { font-size: 13px; color: var(--rg-ink-2); align-self: center; }
.rows { list-style: none; margin: 0; padding: 0; }
.rows li button { display: grid; grid-template-columns: 14px 1fr auto; gap: 8px; align-items: baseline; text-align: left;
  background: none; border: 0; padding: 5px 6px; margin: 0 -6px; width: calc(100% + 12px); border-radius: 8px; cursor: pointer; font-size: 13.5px; line-height: 1.35; }
.rows li button:hover { background: var(--rg-surface-2); }
.rows .y { color: var(--rg-ink-2); font-size: 12px; font-variant-numeric: tabular-nums; }
.more { background: none; border: 0; padding: 4px 0; color: var(--rg-focus); cursor: pointer; font-size: 13px; }
.venue-btn { display: inline-flex; gap: 8px; align-items: baseline; background: none; border: 0; padding: 0; cursor: pointer; text-align: left; font-size: 14px; }
.venue-btn:hover span { text-decoration: underline; text-underline-offset: 3px; }
.venue-full { display: block; color: var(--rg-ink-2); font-size: 12.5px; margin: 2px 0 0 22px; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
.btn { display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 10px; font-size: 13.5px; font-weight: 600;
  text-decoration: none; cursor: pointer; border: 1px solid var(--rg-line); background: none; color: var(--rg-ink); transition: background 150ms, border-color 150ms, transform 150ms; }
.btn:hover { border-color: var(--rg-line-strong); background: var(--rg-surface-2); }
.btn.primary { background: var(--rg-ink); color: var(--rg-card); border-color: var(--rg-ink); }
.btn.primary:hover { transform: translateY(-1px); background: var(--rg-ink); }
.spark { display: block; margin: 4px 0 2px; }
.spark rect { fill: var(--rg-author); }
.spark text { font-size: 10px; fill: var(--rg-ink-2); font-variant-numeric: tabular-nums; }

/* ---------- timeline ---------- */
.timeline { display: flex; align-items: center; gap: 12px; flex: 1 1 240px; max-width: 520px; font-size: 13px; color: var(--rg-ink-2); }
.timeline .play { width: 30px; height: 30px; flex: none; border-radius: 999px; border: 1px solid var(--rg-line); background: var(--rg-card);
  cursor: pointer; display: grid; place-items: center; transition: border-color 150ms; }
.timeline .play:hover { border-color: var(--rg-line-strong); }
.timeline input[type=range] { flex: 1 1 auto; max-width: 420px; accent-color: var(--rg-author); }
.timeline output { font-variant-numeric: tabular-nums; min-width: 9ch; color: var(--rg-ink); }
.nodes g.node.gone, .labels text.gone { opacity: 0 !important; pointer-events: none; }
.edges path.gone { stroke-opacity: 0 !important; }
.nodes g.node.gone .shape { transform: scale(.3); }

/* ---------- menus ---------- */
.menu { position: absolute; right: 56px; bottom: 14px; z-index: 6; background: var(--rg-card); border: 1px solid var(--rg-line);
  border-radius: 12px; box-shadow: var(--rg-shadow); padding: 6px; min-width: 210px; }
.menu[hidden] { display: none; }
.menu button { display: block; width: 100%; text-align: left; background: none; border: 0; padding: 8px 10px; border-radius: 8px; cursor: pointer; font-size: 13.5px; }
.menu button:hover, .menu button:focus-visible { background: var(--rg-surface-2); }
.menu small { display: block; color: var(--rg-ink-2); font-size: 12px; }
.links { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }

/* ---------- side list ---------- */
.side { grid-column: 2; grid-row: 1 / span 3; border-left: 1px solid var(--rg-line); display: flex; flex-direction: column; min-height: 0;
  background: color-mix(in srgb, var(--rg-surface-2) 55%, var(--rg-surface)); }
:host([view="compact"]) .rg:not(.list-open) .side { display: none; }
.search { padding: 16px 14px 8px; }
.search label { display: block; font-size: 11.5px; letter-spacing: .06em; text-transform: uppercase; color: var(--rg-ink-2); font-weight: 600; margin-bottom: 6px; }
.field { position: relative; }
.field svg { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: var(--rg-ink-2); pointer-events: none; }
.search input { width: 100%; padding: 8px 10px 8px 32px; border-radius: 10px; border: 1px solid var(--rg-line); background: var(--rg-card);
  color: var(--rg-ink); font: inherit; transition: border-color 150ms, box-shadow 150ms; }
.search input:focus { outline: none; border-color: var(--rg-focus); box-shadow: 0 0 0 3px color-mix(in srgb, var(--rg-focus) 22%, transparent); }
.count { font-size: 12px; color: var(--rg-ink-2); padding: 0 14px 6px; }
ul[role="listbox"] { list-style: none; margin: 0; padding: 0 8px 10px; overflow: auto; flex: 1 1 auto; min-height: 0; }
li.group { font-size: 11px; letter-spacing: .07em; text-transform: uppercase; color: var(--rg-ink-2); font-weight: 600; padding: 12px 8px 4px; }
li[role="option"] { display: flex; gap: 9px; align-items: baseline; padding: 6px 8px; border-radius: 8px; cursor: pointer; font-size: 13.5px; line-height: 1.35; }
li[role="option"]:hover { background: var(--rg-surface-2); }
li[role="option"] svg { flex: none; transform: translateY(1px); }
li[role="option"] .meta { margin-left: auto; color: var(--rg-ink-2); font-size: 12px; font-variant-numeric: tabular-nums; padding-left: 6px; }
li[role="option"].active { box-shadow: inset 0 0 0 2px var(--rg-focus); }
li[role="option"][aria-selected="true"] { background: color-mix(in srgb, var(--rg-focus) 13%, transparent); }

:focus-visible { outline: 2px solid var(--rg-focus); outline-offset: 2px; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.error { padding: 20px; color: var(--rg-ink-2); }

@media (max-width: 760px) {
  .rg, :host([view="compact"]) .rg.list-open { grid-template-columns: 1fr; grid-template-rows: auto auto minmax(320px, 1fr) auto; height: auto; }
  .stage { grid-row: 3; height: max(340px, calc(var(--rg-height) * .7)); }
  :host([view="compact"]) .stage { grid-row: 1 / span 3; }
  .side { grid-column: 1; grid-row: 4; border-left: 0; border-top: 1px solid var(--rg-line); max-height: 420px; }
  .tools { flex-direction: row; }
  .credit { left: auto; right: 12px; bottom: auto; top: 10px; }
  .side-tab { display: none; }
  .rg.list-closed .side { display: flex; }
}
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition: none !important; animation: none !important; } }
`;

const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function swatch(type: string, size = 12): string {
  const st = styleFor(type);
  return `<svg class="sw" width="${size}" height="${size}" viewBox="${-size / 2} ${-size / 2} ${size} ${size}" aria-hidden="true"><path d="${shapePath(type, size * 0.36)}" fill="var(${st.cssVar}, var(--rg-other))"/></svg>`;
}

/** Only http(s) and mailto links are rendered. */
function safeUrl(u: unknown): string | undefined {
  return typeof u === "string" && /^(https?:|mailto:)/i.test(u) ? u : undefined;
}

const SEARCH_ICON = `<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M11 11l3.5 3.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
const SUN = `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`;
const MOON = `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 9.6A5.6 5.6 0 0 1 6.4 2.5a5.6 5.6 0 1 0 7.1 7.1z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
const DOWNLOAD = `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5v8M4.5 7.5 8 11l3.5-3.5M3 13.5h10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const PLAY = `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.8v8.4L10 6z" fill="currentColor"/></svg>`;
const PAUSE = `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 2h2v8H3zM7 2h2v8H7z" fill="currentColor"/></svg>`;
const CHEVRON = `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const LIST_KEY = "research-graph:list";
const CREDIT_URL = "https://github.com/al1yass2n/scholarnet";
const EXT = `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2.5h5v5M9.5 2.5 3 9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export class ResearchGraph extends HTMLElement {
  static observedAttributes = ["src", "view", "labels", "full-view-href", "header", "theme", "axis", "list", "layout", "credit"];

  #graph?: Graph;
  #nodes: ViewNode[] = [];
  #byId = new Map<string, ViewNode>();
  #adj = new Map<string, Link[]>();
  #hidden = new Set<string>();
  #selected?: string;
  #active = -1;
  #options: ViewNode[] = [];
  #root: ShadowRoot;
  #svg?: Selection<SVGSVGElement, unknown, null, undefined>;
  #zoom?: ZoomBehavior<SVGSVGElement, unknown>;
  #transform: ZoomTransform = zoomIdentity;
  #loadToken = 0;
  #resize?: ResizeObserver;
  #ids = new Map<string, string>();
  #returnFocus?: HTMLElement | null;
  /** Show papers up to this year (undefined: all). */
  #until?: number;
  #layout: "network" | "timeline" = "network";
  /** Period picked on the axis: only its papers (and their people and venues) show. */
  #period?: [number, number];
  #playTimer?: number;
  /** Ids currently shown, after type filters and the year slider. */
  #vis = new Set<string>();

  constructor() {
    super();
    this.#root = this.attachShadow({ mode: "open" });
  }

  /** Set graph data directly instead of using `src`. */
  set data(g: Graph) { this.#setGraph(g); }
  get data(): Graph | undefined { return this.#graph; }

  /** Select a node by id and open its card (or close with undefined). */
  select(id?: string) { this.#select(id, { center: true }); }

  connectedCallback() { if (!this.#graph) this.#load(); }
  disconnectedCallback() { this.#resize?.disconnect(); this.#stopPlay(); }

  attributeChangedCallback(name: string, oldV: string | null, newV: string | null) {
    if (oldV === newV || !this.isConnected) return;
    if (name === "theme") { this.#syncThemeButton(); return; }
    if (name === "layout" && this.#graph) { this.setLayout(newV === "timeline" ? "timeline" : "network"); return; }
    if (name === "src") this.#load();
    else if (this.#graph) this.#render();
  }

  get #compact() { return this.getAttribute("view") === "compact"; }
  get #self() { return this.#graph?.meta.self; }

  async #load() {
    const token = ++this.#loadToken;
    const inline = this.querySelector('script[type="application/json"]');
    try {
      let g: Graph;
      if (inline?.textContent?.trim()) g = JSON.parse(inline.textContent);
      else {
        const src = this.getAttribute("src");
        if (!src) return;
        const res = await fetch(src);
        if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
        g = await res.json();
      }
      if (token === this.#loadToken) this.#setGraph(g);
    } catch (err) {
      this.#root.innerHTML = `<style>${CSS}</style><div class="error" role="alert">Could not load the research graph (${esc((err as Error).message ?? err)}).</div>`;
    }
  }

  #setGraph(g: Graph) {
    if (!g || !Array.isArray(g.nodes) || !Array.isArray(g.edges)) throw new Error("Not a scholarnet graph");
    const laid = g.nodes.every((n) => typeof n.x === "number" && typeof n.y === "number") ? g : layoutGraph(g);
    const degree = new Map<string, number>();
    for (const e of laid.edges) {
      degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
      degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
    }
    this.#graph = laid;
    this.#nodes = laid.nodes.map((n) => {
      const d = degree.get(n.id) ?? 0;
      return { ...n, x: n.x!, y: n.y!, nx: n.x!, ny: n.y!, degree: d, r: nodeRadius(n.type, d) };
    });
    this.#layout = this.getAttribute("layout") === "timeline" && this.#canTimeline ? "timeline" : "network";
    this.#placeNodes();
    this.#byId = new Map(this.#nodes.map((n) => [n.id, n]));
    this.#adj = new Map(this.#nodes.map((n) => [n.id, []]));
    for (const e of laid.edges) {
      const a = this.#byId.get(e.source), b = this.#byId.get(e.target);
      if (!a || !b) continue;
      this.#adj.get(a.id)!.push({ node: b, edge: e });
      this.#adj.get(b.id)!.push({ node: a, edge: e });
    }
    this.#selected = undefined;
    this.#transform = zoomIdentity;
    this.#until = undefined;
    this.#computeVisible();
    this.#render();
    this.dispatchEvent(new CustomEvent("graph-load", { detail: { graph: laid } }));
  }

  get #canTimeline() { return this.#nodes.length > 0 && this.#nodes.every((n) => typeof n.tx === "number" && typeof n.ty === "number"); }

  #placeNodes() {
    for (const n of this.#nodes) {
      const t = this.#layout === "timeline";
      n.x = t ? n.tx! : n.nx;
      n.y = t ? n.ty! : n.ny;
    }
  }

  /** Switch between the default network layout and the opt-in timeline (papers placed by year). */
  setLayout(layout: "network" | "timeline") {
    if (layout === this.#layout || (layout === "timeline" && !this.#canTimeline)) return;
    this.#period = undefined;
    const keep = this.#selected;
    this.#layout = layout;
    this.#placeNodes();
    this.#transform = zoomIdentity;
    this.#render();
    if (keep && this.#vis.has(keep)) this.#select(keep);
    this.dispatchEvent(new CustomEvent("layout-change", { detail: { layout } }));
  }

  #domId(id: string): string {
    let v = this.#ids.get(id);
    if (!v) { v = `n${this.#ids.size}`; this.#ids.set(id, v); }
    return v;
  }

  // ================================================================ render

  #render() {
    const g = this.#graph!;
    const compact = this.#compact;
    const types = [...new Set(this.#nodes.map((n) => n.type))].sort((a, b) => typeRank(a) - typeRank(b));
    const count = (t: string) => this.#nodes.filter((n) => n.type === t).length;
    const title = g.meta.title ?? "Research network";
    const rawHref = this.getAttribute("full-view-href");
    const href = rawHref && (safeUrl(rawHref) || /^[/#.]/.test(rawHref)) ? rawHref : undefined;

    this.#root.innerHTML = `<style>${CSS}</style>
<div class="rg" part="root">
  <header part="header"><h2>${esc(title)}</h2><div class="stats">${this.#statsHtml()}</div></header>
  ${compact ? "" : `<div class="bar">
    ${this.#timelineHtml()}
    <div class="legend" role="group" aria-label="Show or hide node types">${types.map((t) =>
      `<button type="button" class="chip" data-type="${esc(t)}" aria-pressed="${!this.#hidden.has(t)}">${swatch(t)}${esc(styleFor(t).plural)} <span class="n">${count(t)}</span></button>`).join("")}</div>
    <button type="button" class="period" hidden aria-label="Show all years again"><span>Showing</span> <b></b> <span aria-hidden="true">✕</span></button>
  </div>`}
  <div class="stage" part="stage">
    <svg class="graph" role="img" aria-label="${esc(title)}. ${esc(summary(g))} Use the list to explore it with a keyboard.">
      <defs><radialGradient id="rg-halo"><stop offset="0" stop-color="var(${SELF_RING.cssVar})" stop-opacity=".38"/><stop offset="1" stop-color="var(${SELF_RING.cssVar})" stop-opacity="0"/></radialGradient></defs>
      <g class="viewport"><g class="axis"></g><g class="edges"></g><g class="nodes"></g><g class="labels"></g></g>
    </svg>
    ${compact
      ? `<div class="caption">${href ? `<a href="${esc(href)}" part="full-link">Explore the full network →</a>` : ""}<button type="button" class="toggle-list" aria-expanded="false">Browse as a list</button></div><div class="hint" aria-hidden="true">Click any node for details</div>`
      : `<div class="tools"><button type="button" data-zoom="in" aria-label="Zoom in">+</button><button type="button" data-zoom="out" aria-label="Zoom out">−</button><button type="button" data-zoom="reset" aria-label="Reset view">⤢</button><button type="button" class="theme-btn" aria-label="Switch to dark theme"></button><button type="button" class="dl-btn" aria-label="Download image" aria-haspopup="menu" aria-expanded="false">${DOWNLOAD}</button></div>
      <div class="menu" role="menu" hidden><button type="button" role="menuitem" data-export="png">PNG image<small>For slides and documents</small></button><button type="button" role="menuitem" data-export="svg">SVG image<small>Sharp at any size, for print and CVs</small></button><button type="button" role="menuitem" data-export="share">Share image<small>1200×630, for X, LinkedIn and Mastodon</small></button></div>`}
    ${this.getAttribute("credit") === "none" ? "" : `<a class="credit" part="credit" href="${CREDIT_URL}" target="_blank" rel="noopener">Made with <b>scholarnet</b> · Build your own</a>`}
    <div class="tip" aria-hidden="true"></div>
    <section class="card" part="card" role="dialog" aria-modal="false" aria-labelledby="card-title" tabindex="-1" hidden></section>
  </div>
  <aside class="side" id="side" part="panel" aria-label="${esc(title)}: list">
    <div class="search">
      <label for="q">Browse</label>
      <div class="field">${SEARCH_ICON}<input id="q" type="search" placeholder="Search people, papers, venues" autocomplete="off" spellcheck="false"
        role="combobox" aria-expanded="true" aria-controls="list" aria-autocomplete="list" /></div>
    </div>
    <div class="count" aria-live="polite"></div>
    <ul id="list" role="listbox" aria-label="People, papers and venues"></ul>
  </aside>
  ${compact ? "" : `<button type="button" class="side-tab" aria-controls="side" aria-expanded="true" aria-label="Hide list" title="Hide list">${CHEVRON}</button>`}
  <div class="sr" aria-live="polite" id="announce"></div>
</div>`;

    this.#drawGraph();
    this.#bindControls();
    this.#renderList();
    this.#highlight(undefined);
  }

  #statsHtml(): string {
    const shown = this.#nodes.filter((x) => this.#vis.has(x.id) || (this.#hidden.has(x.type) && this.#until === undefined));
    const n = (t: string) => shown.filter((x) => x.type === t).length;
    const people = n("author") - (this.#self && shown.some((x) => x.id === this.#self) ? 1 : 0);
    const venues = n("conference") + n("journal");
    const years = shown.filter((x) => x.type === "paper").map((x) => x.attrs.year).filter((y): y is number => typeof y === "number");
    const span = years.length ? (Math.min(...years) === Math.max(...years) ? `${years[0]}` : `${Math.min(...years)}–${Math.max(...years)}`) : "";
    const parts = [
      `<span><b>${n("paper")}</b> papers</span>`,
      `<span><b>${people}</b> ${this.#self ? "collaborators" : "authors"}</span>`,
      `<span><b>${venues}</b> venues</span>`,
    ];
    if (span) parts.push(`<span>${span}</span>`);
    return parts.join("");
  }

  #drawGraph() {
    const svgEl = this.#root.querySelector<SVGSVGElement>("svg.graph")!;
    const svg = select(svgEl);
    this.#svg = svg;
    const vp = svg.select<SVGGElement>("g.viewport");
    const self = this.#self;

    // Frame the precomputed layout, leaving room for labels, legend and the year axis.
    const xs = this.#nodes.map((n) => n.x), ys = this.#nodes.map((n) => n.y);
    const ticksX = this.#layout === "timeline" && this.#graph!.meta.axis?.length ? this.#graph!.meta.axis : [];
    let minX = Math.min(...xs, ...ticksX.map((t) => t.x0)) - 90, maxX = Math.max(...xs, ...ticksX.map((t) => t.x1)) + 90;
    // Long records fill the width, so keep the zoom buttons off the axis.
    if (ticksX.length && !this.#compact) maxX += (maxX - minX) * 0.05;
    const minY = Math.min(...ys) - 46, maxY = Math.max(...ys) + 58;
    svg.attr("viewBox", `${minX} ${minY} ${maxX - minX} ${maxY - minY}`);

    // Year axis: papers are placed left to right by publication year, so the
    // axis says how to read the horizontal position. Hide it with axis="none".
    // Long records group older years into bands (meta.axis). Drag along the
    // axis, or click a year, to zoom into that period.
    const ticks = this.#layout === "timeline" ? axisTicks(this.#graph!) : [];
    this.#root.querySelector(".stage")?.classList.toggle("timeline", ticks.length > 1);
    if (ticks.length > 1) this.#drawAxis(vp.select<SVGGElement>(".axis"), ticks, minY, maxY);

    const edges = this.#graph!.edges.filter((e) => this.#byId.has(e.source) && this.#byId.has(e.target));
    vp.select(".edges").selectAll("path").data(edges).join("path")
      .attr("class", (e) => {
        const t = this.#byId.get(e.target)!.type;
        return [t === "conference" || t === "journal" || t === "topic" ? `to-${t}` : "", e.attrs?.form === "abstract" ? "abstract" : ""].join(" ");
      })
      .attr("d", (e) => {
        const a = this.#byId.get(e.source)!, b = this.#byId.get(e.target)!;
        return arc(a.x, a.y, b.x, b.y);
      });

    // Papers underneath, so larger author and venue nodes stay easy to click.
    const order = (n: ViewNode) => (n.type === "paper" ? 0 : n.id === self ? 2 : 1);
    const nodeSel = vp.select(".nodes").selectAll<SVGGElement, ViewNode>("g")
      .data([...this.#nodes].sort((a, b) => order(a) - order(b)), (d) => d.id).join("g")
      .attr("class", "node")
      .attr("data-id", (d) => d.id);
    nodeSel.filter((d) => d.id === self).append("circle").attr("class", "halo").attr("r", (d) => d.r * 3.2);
    nodeSel.append("circle").attr("class", "hit").attr("r", (d) => Math.max(d.r + 5, 11));
    nodeSel.filter((d) => d.id === self || d.attrs.member === true).append("circle").attr("class", "ring").attr("r", (d) => d.r + 4.5);
    nodeSel.append("path").attr("class", (d) => (d.type === "paper" && isInformal(d.attrs) ? "shape outline" : "shape"))
      .attr("d", (d) => shapePath(d.type, d.r))
      .attr("fill", (d) => `var(${styleFor(d.type).cssVar}, var(--rg-other))`)
      .style("color", (d) => `var(${styleFor(d.type).cssVar}, var(--rg-other))`);
    const withInitials = initialsSet(this.#nodes, (n) => n.r);
    nodeSel.filter((d) => withInitials.has(d.id))
      .append("text").attr("class", "ini").attr("aria-hidden", "true")
      .style("font-size", (d) => `${(d.r * (initials(d.label).length > 1 ? 0.74 : 0.9)).toFixed(1)}px`)
      .text((d) => initials(d.label));

    // Labels: people and venues by importance; papers appear on focus.
    const ranked = this.#nodes.filter((n) => n.type !== "paper")
      .sort((a, b) => (b.id === self ? 2 : b.attrs.member ? 1 : 0) - (a.id === self ? 2 : a.attrs.member ? 1 : 0) ||
        Number(a.type === "topic") - Number(b.type === "topic") || b.degree - a.degree);
    const nLabels = Number(this.getAttribute("labels") ?? (ranked.length <= 30 ? ranked.length : this.#compact ? 10 : 16));
    const always = new Set(ranked.slice(0, nLabels).map((n) => n.id));
    const key = new Set(ranked.slice(0, 5).map((n) => n.id));
    const short = (s: string) => (s.length > 36 ? s.slice(0, 34).trimEnd() + "…" : s);
    const labelSel = vp.select(".labels").selectAll<SVGTextElement, ViewNode>("text").data(this.#nodes).join("text")
      .attr("class", (d) => [always.has(d.id) ? "always" : "minor", key.has(d.id) ? "key" : "", d.id === self ? "self" : ""].join(" "))
      .attr("x", (d) => d.x)
      .text((d) => short(d.label));

    // Keep marks and text a constant on-screen size whatever the element's size.
    const fit = () => {
      const vb = svgEl.viewBox.baseVal, w = svgEl.clientWidth, h = svgEl.clientHeight;
      if (!w || !h || !vb.width) return;
      const s = Math.max(vb.width / w, vb.height / h);
      svgEl.style.setProperty("--s", String(s));
      svgEl.classList.toggle("narrow", w < 460);
      nodeSel.attr("transform", (d) => `translate(${d.x},${d.y}) scale(${s})`);
      const shown = placeLabels(ranked.filter((n) => always.has(n.id))
        .map((n) => ({ id: n.id, x: n.x, y: n.y - (n.r + 7) * s, below: n.y + (n.r + 7 + 11.5) * s, text: short(n.label) })), 11.5 * s,
        this.#nodes.filter((n) => withInitials.has(n.id) || n.id === self).map((n) => ({ id: n.id, x: n.x, y: n.y, r: n.r * s })));
      labelSel.attr("y", (d) => shown.get(d.id) ?? d.y - (d.r + 7) * s);
      labelSel.classed("crowded", (d) => always.has(d.id) && !shown.has(d.id));
      this.#positionCard();
    };
    this.#resize?.disconnect();
    this.#resize = new ResizeObserver(fit);
    this.#resize.observe(svgEl);

    // Pointer interaction
    const tip = this.#root.querySelector<HTMLDivElement>(".tip")!;
    const stage = this.#root.querySelector<HTMLDivElement>(".stage")!;
    nodeSel
      .on("click", (ev: MouseEvent, d) => {
        ev.stopPropagation();
        tip.classList.remove("show");
        if (this.#selected === d.id) this.#select(undefined);
        else this.#select(d.id, { focusCard: true });
      })
      .on("pointerenter", (ev: PointerEvent, d) => {
        const box = stage.getBoundingClientRect();
        tip.innerHTML = `${esc(short(d.label))}<span class="t">${esc(styleFor(d.type).label)}</span>`;
        tip.style.left = `${ev.clientX - box.left}px`;
        tip.style.top = `${ev.clientY - box.top}px`;
        tip.classList.add("show");
        if (!this.#selected) this.#highlight(d.id);
      })
      .on("pointerleave", () => { tip.classList.remove("show"); if (!this.#selected) this.#highlight(undefined); });
    svg.on("click", () => this.#select(undefined));

    this.#zoom = zoom<SVGSVGElement, unknown>().scaleExtent([0.6, 8])
      .filter((ev: Event) => !(ev as MouseEvent).button)
      .on("zoom", (ev) => {
        this.#transform = ev.transform;
        vp.attr("transform", ev.transform.toString());
        this.#positionCard();
      });
    if (!this.#compact) svg.call(this.#zoom).on("dblclick.zoom", null);
    vp.attr("transform", this.#transform.toString());

    this.#applyHidden();
    this.#entrance(nodeSel);
  }

  #drawAxis(axisG: Selection<SVGGElement, unknown, null, undefined>, ticks: AxisTick[], minY: number, maxY: number) {
    const x0 = ticks[0].x0, x1 = ticks[ticks.length - 1].x1;
    if (this.#graph!.meta.axis?.length) {
      // Faint guides between bands, so each period reads as a region.
      for (const t of ticks.slice(1)) axisG.append("line").attr("class", "guide").attr("x1", t.x0).attr("x2", t.x0).attr("y1", minY + 20).attr("y2", maxY - 30);
    }
    const strip = axisG.append("rect").attr("class", "strip")
      .attr("x", x0).attr("width", x1 - x0).attr("y", maxY - 44).attr("height", 44);
    axisG.append("line").attr("class", "base").attr("x1", x0).attr("x2", x1).attr("y1", maxY - 30).attr("y2", maxY - 30);
    axisG.append("text").attr("class", "name").attr("x", x1).attr("y", maxY - 36).text("Year published →");
    const g = axisG.selectAll("g").data(ticks).join("g");
    g.append("line").attr("x1", (t) => t.x).attr("x2", (t) => t.x).attr("y1", maxY - 33).attr("y2", maxY - 27);
    g.append("text").attr("class", "tick").attr("x", (t) => t.x).attr("y", maxY - 10).text((t) => t.label)
      .attr("tabindex", 0).attr("role", "button")
      .attr("aria-label", (t) => `Show only ${t.from === t.to ? t.from : `${t.from} to ${t.to}`}`)
      .on("click", (ev: MouseEvent, t) => { ev.stopPropagation(); this.#focusPeriod([t.from, t.to]); })
      .on("keydown", (ev: KeyboardEvent, t) => {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); this.#focusPeriod([t.from, t.to]); }
      });

    // Brush: drag along the axis to zoom into a period.
    const brush = axisG.append("rect").attr("class", "brush").attr("y", maxY - 44).attr("height", 44).attr("width", 0).style("display", "none");
    const vpNode = axisG.node()!.parentNode as SVGGElement;
    const toX = (ev: PointerEvent) => {
      const m = vpNode.getScreenCTM();
      if (!m) return 0;
      const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m.inverse());
      return Math.max(x0, Math.min(x1, p.x));
    };
    let start: number | undefined;
    const el = strip.node()!;
    const stop = (ev: Event) => ev.stopPropagation();
    el.addEventListener("mousedown", stop);
    el.addEventListener("touchstart", stop, { passive: true });
    el.addEventListener("click", stop);
    el.addEventListener("pointerdown", (ev) => {
      ev.stopPropagation();
      start = toX(ev);
      el.setPointerCapture(ev.pointerId);
      brush.attr("x", start).attr("width", 0).style("display", null);
    });
    el.addEventListener("pointermove", (ev) => {
      if (start === undefined) return;
      const x = toX(ev);
      brush.attr("x", Math.min(start, x)).attr("width", Math.abs(x - start));
    });
    el.addEventListener("pointerup", (ev) => {
      if (start === undefined) return;
      const x = toX(ev), a = Math.min(start, x), b = Math.max(start, x);
      start = undefined;
      brush.style("display", "none");
      const hit = b - a > 6 ? ticks.filter((t) => t.x1 > a && t.x0 < b) : ticks.filter((t) => x >= t.x0 && x <= t.x1);
      if (hit.length) this.#focusPeriod([Math.min(...hit.map((t) => t.from)), Math.max(...hit.map((t) => t.to))]);
    });
  }

  /** Show only one period of the timeline, and zoom to fit it. Undefined shows everything. */
  #focusPeriod(period?: [number, number]) {
    this.#period = period;
    this.#computeVisible();
    this.#applyHidden();
    this.#renderList();
    if (this.#selected && !this.#vis.has(this.#selected)) this.#select(undefined);
    else this.#highlight(this.#selected);
    const label = period ? (period[0] === period[1] ? `${period[0]}` : `${period[0]}–${period[1]}`) : "";
    const chip = this.#root.querySelector<HTMLButtonElement>(".period");
    if (chip) {
      chip.hidden = !period;
      chip.querySelector("b")!.textContent = label;
    }
    const svg = this.#svg;
    if (!svg) return;
    const shown = this.#nodes.filter((n) => this.#vis.has(n.id));
    if (!period || !shown.length) { this.#animateTo(zoomIdentity); return; }
    const vb = svg.node()!.viewBox.baseVal;
    const xs = shown.map((n) => n.x), ys = shown.map((n) => n.y);
    const x0 = Math.min(...xs) - 70, x1 = Math.max(...xs) + 70, y0 = Math.min(...ys) - 40, y1 = Math.max(...ys) + 40;
    const k = Math.max(1, Math.min(3, vb.width / (x1 - x0), vb.height / (y1 - y0)));
    const cx = vb.x + vb.width / 2, cy = vb.y + vb.height / 2;
    this.#animateTo(zoomIdentity.translate(cx - ((x0 + x1) / 2) * k, cy - ((y0 + y1) / 2) * k).scale(k));
    const a = this.#root.querySelector("#announce");
    if (a) a.textContent = `Showing ${label} only: ${shown.filter((n) => n.type === "paper").length} papers.`;
  }

  /** A short reveal in publication order. Skipped when reduced motion is requested. */
  #entrance(nodeSel: Selection<SVGGElement, ViewNode, any, unknown>) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const yearOf = (d: ViewNode) => (typeof d.attrs.year === "number" ? d.attrs.year : (d.attrs.firstYear as number | undefined));
    const years = this.#nodes.map(yearOf).filter((y): y is number => typeof y === "number");
    const y0 = Math.min(...years), y1 = Math.max(...years);
    nodeSel.each(function (d) {
      const y = yearOf(d) ?? y1;
      const delay = y1 > y0 ? ((y - y0) / (y1 - y0)) * 650 : 0;
      this.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" });
    });
    const edges = this.#root.querySelector<SVGGElement>(".edges");
    edges?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, delay: 250, easing: "ease-out", fill: "backwards" });
  }

  #bindControls() {
    const r = this.#root;
    r.querySelectorAll<HTMLButtonElement>(".chip").forEach((b) =>
      b.addEventListener("click", () => {
        const t = b.dataset.type!;
        if (this.#hidden.has(t)) this.#hidden.delete(t); else this.#hidden.add(t);
        b.setAttribute("aria-pressed", String(!this.#hidden.has(t)));
        this.#computeVisible();
        if (this.#selected && !this.#vis.has(this.#selected)) this.#select(undefined);
        this.#applyHidden();
        this.#renderList();
        this.#highlight(this.#selected);
        if (this.#selected) this.#renderCard();
      }));
    r.querySelectorAll<HTMLButtonElement>("[data-zoom]").forEach((b) =>
      b.addEventListener("click", () => {
        const k = b.dataset.zoom;
        if (k === "reset") { if (this.#period) this.#focusPeriod(undefined); else this.#animateTo(zoomIdentity); }
        else this.#animateTo(this.#transform.scale(k === "in" ? 1.4 : 1 / 1.4), true);
      }));
    r.querySelector(".play")?.addEventListener("click", () => this.#togglePlay());
    r.querySelector<HTMLInputElement>("#yr")?.addEventListener("input", (ev) => {
      this.#stopPlay();
      this.#setUntil(Number((ev.target as HTMLInputElement).value));
    });
    r.querySelector(".theme-btn")?.addEventListener("click", () => this.#toggleTheme());
    this.#syncThemeButton();
    matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => this.#syncThemeButton());
    r.querySelector(".dl-btn")?.addEventListener("click", (ev) => {
      ev.stopPropagation();
      this.#setMenu(r.querySelector<HTMLElement>(".menu")!.hidden !== false);
    });
    const menu = r.querySelector<HTMLElement>(".menu");
    menu?.addEventListener("click", (ev) => {
      const b = (ev.target as Element).closest<HTMLElement>("[data-export]");
      if (!b) return;
      this.#setMenu(false);
      this.#export(b.dataset.export as "png" | "svg");
    });
    menu?.addEventListener("keydown", (ev) => {
      const items = [...menu.querySelectorAll<HTMLButtonElement>("button")];
      const i = items.indexOf(r.activeElement as HTMLButtonElement);
      if (ev.key === "Escape") { this.#setMenu(false); r.querySelector<HTMLButtonElement>(".dl-btn")?.focus(); }
      else if (ev.key === "ArrowDown") { ev.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    });
    r.querySelector(".rg")?.addEventListener("click", (ev) => {
      if (menu && !menu.hidden && !(ev.target as Element).closest(".menu,.dl-btn")) this.#setMenu(false);
    });

    r.querySelector<HTMLButtonElement>(".period")?.addEventListener("click", () => this.#focusPeriod(undefined));
    r.querySelector<HTMLButtonElement>(".side-tab")?.addEventListener("click", () =>
      this.#setSideOpen(r.querySelector(".rg")!.classList.contains("list-closed"), true));
    if (!this.#compact) this.#setSideOpen(this.#sidePref());

    const toggle = r.querySelector<HTMLButtonElement>(".toggle-list");
    toggle?.addEventListener("click", () => this.#setListOpen(!r.querySelector(".rg")!.classList.contains("list-open"), true));

    const input = r.querySelector<HTMLInputElement>("#q")!;
    input.addEventListener("input", () => { this.#active = -1; this.#renderList(); });
    input.addEventListener("keydown", (ev) => {
      const n = this.#options.length;
      if (ev.key === "ArrowDown") { ev.preventDefault(); this.#setActive(Math.min(n - 1, this.#active + 1)); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); this.#setActive(Math.max(0, this.#active - 1)); }
      else if (ev.key === "Enter") {
        ev.preventDefault();
        const opt = this.#options[this.#active >= 0 ? this.#active : 0];
        if (opt) this.#select(opt.id, { center: true, focusCard: true });
      } else if (ev.key === "Escape") {
        if (this.#selected) this.#select(undefined);
        else if (input.value) { input.value = ""; this.#renderList(); }
      }
    });
    r.querySelector("#list")!.addEventListener("click", (ev) => {
      const li = (ev.target as Element).closest<HTMLLIElement>("li[role=option]");
      if (li) this.#select(li.dataset.id, { center: true, focusCard: true });
    });

    const card = r.querySelector<HTMLElement>(".card")!;
    card.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") { ev.stopPropagation(); this.#select(undefined); }
    });
    card.addEventListener("click", (ev) => {
      const t = (ev.target as Element).closest<HTMLElement>("[data-goto],[data-act]");
      if (!t) return;
      if (t.dataset.goto) this.#select(t.dataset.goto, { center: true, focusCard: true });
      else if (t.dataset.act === "close") this.#select(undefined);
      else if (t.dataset.act === "more") {
        t.closest("section")?.querySelectorAll<HTMLElement>("li[hidden]").forEach((li) => (li.hidden = false));
        t.remove();
      } else if (t.dataset.act === "cite") this.#copyCitation(t);
      else if (t.dataset.act === "bibtex") {
        const n = this.#selected ? this.#byId.get(this.#selected) : undefined;
        if (typeof n?.attrs.bibtex === "string") this.#copy(t, n.attrs.bibtex, "Copy BibTeX", "BibTeX copied.");
      }
    });
  }

  /** Saved show/hide choice for the side list, else the list="closed" attribute. */
  #sidePref(): boolean {
    try {
      const saved = localStorage.getItem(LIST_KEY);
      if (saved) return saved === "open";
    } catch { /* storage blocked */ }
    return this.getAttribute("list") !== "closed";
  }

  /** Full view: show or hide the side list. The choice is remembered. */
  #setSideOpen(open: boolean, user = false) {
    const r = this.#root;
    const rg = r.querySelector(".rg");
    const btn = r.querySelector<HTMLButtonElement>(".side-tab");
    if (!rg || !btn) return;
    const hadFocus = !open && r.querySelector(".side")?.contains(r.activeElement);
    rg.classList.toggle("list-closed", !open);
    btn.setAttribute("aria-expanded", String(open));
    btn.setAttribute("aria-label", open ? "Hide list" : "Show list");
    btn.title = open ? "Hide list" : "Show list";
    if (!user) return;
    try { localStorage.setItem(LIST_KEY, open ? "open" : "closed"); } catch { /* storage blocked */ }
    if (hadFocus) btn.focus();
    this.dispatchEvent(new CustomEvent("list-toggle", { detail: { open } }));
  }

  #setListOpen(open: boolean, focus = false) {
    const r = this.#root;
    const rg = r.querySelector(".rg");
    if (!rg || !this.#compact) return;
    rg.classList.toggle("list-open", open);
    const toggle = r.querySelector<HTMLButtonElement>(".toggle-list");
    toggle?.setAttribute("aria-expanded", String(open));
    if (toggle) toggle.textContent = open ? "Hide list" : "Browse as a list";
    if (open && focus) r.querySelector<HTMLInputElement>("#q")!.focus();
  }

  // ================================================================ list

  #renderList() {
    const r = this.#root;
    const input = r.querySelector<HTMLInputElement>("#q")!;
    const terms = fold(input.value).split(/\s+/).filter(Boolean);
    const matches = (n: ViewNode) => {
      const hay = fold([n.label, n.attrs.fullName, n.attrs.acronym, n.attrs.year, ...((n.attrs.variants as string[]) ?? [])].filter(Boolean).join(" "));
      return terms.every((t) => hay.includes(t));
    };
    const visible = this.#nodes.filter((n) => this.#vis.has(n.id) && matches(n));
    const groups = new Map<string, ViewNode[]>();
    for (const n of visible) groups.set(n.type, [...(groups.get(n.type) ?? []), n]);

    this.#options = [];
    let html = "";
    for (const t of [...groups.keys()].sort((a, b) => typeRank(a) - typeRank(b))) {
      const items = groups.get(t)!.sort((a, b) =>
        t === "paper" ? year(b) - year(a) || a.label.localeCompare(b.label)
          : (b.id === this.#self ? 1 : 0) - (a.id === this.#self ? 1 : 0) || b.degree - a.degree || a.label.localeCompare(b.label));
      const gid = `g-${t}`;
      html += `<li class="group" role="presentation" id="${gid}">${esc(styleFor(t).plural)} · ${items.length}</li>`;
      for (const n of items) {
        this.#options.push(n);
        const count = Number(n.attrs.paperCount ?? n.degree);
        const meta = n.type === "paper" ? (n.attrs.year ?? "") : count;
        const aria = n.type === "paper" ? `${n.label}${meta ? `, ${meta}` : ""}` : `${n.label}, ${count} paper${count === 1 ? "" : "s"}`;
        html += `<li role="option" id="o-${this.#domId(n.id)}" data-id="${esc(n.id)}" aria-selected="${n.id === this.#selected}" aria-describedby="${gid}" aria-label="${esc(aria)}">${swatch(n.type)}<span>${esc(n.label)}</span><span class="meta" aria-hidden="true">${esc(meta)}</span></li>`;
      }
    }
    r.querySelector("#list")!.innerHTML = html || `<li class="group" role="presentation">No matches</li>`;
    r.querySelector(".count")!.textContent = terms.length
      ? `${visible.length} match${visible.length === 1 ? "" : "es"}`
      : `${visible.length} items · ↑↓ to move, Enter to open`;
    if (this.#active >= this.#options.length) this.#active = this.#options.length - 1;
    this.#setActive(this.#active, false);
  }

  #setActive(i: number, scroll = true) {
    const r = this.#root;
    r.querySelectorAll("li.active").forEach((li) => li.classList.remove("active"));
    const input = r.querySelector<HTMLInputElement>("#q")!;
    this.#active = i;
    const n = this.#options[i];
    if (!n) { input.removeAttribute("aria-activedescendant"); return; }
    const li = r.querySelector<HTMLLIElement>(`#o-${this.#domId(n.id)}`);
    li?.classList.add("active");
    input.setAttribute("aria-activedescendant", `o-${this.#domId(n.id)}`);
    if (scroll) li?.scrollIntoView({ block: "nearest" });
    if (!this.#selected) this.#highlight(n.id);
  }

  // ================================================================ selection

  #select(id?: string, opts: { center?: boolean; focusCard?: boolean } = {}) {
    if (id && !this.#byId.has(id)) return;
    const wasOpen = !!this.#selected;
    if (id && !wasOpen) this.#returnFocus = (this.#root.activeElement as HTMLElement | null) ?? null;
    this.#selected = id;
    this.#root.querySelectorAll("li[role=option]").forEach((li) =>
      li.setAttribute("aria-selected", String((li as HTMLElement).dataset.id === id)));
    this.#highlight(id);
    const n = id ? this.#byId.get(id) : undefined;
    this.#root.querySelector("#announce")!.textContent = n
      ? `${styleFor(n.type).label} ${n.label}. Details opened.`
      : "Details closed.";
    if (n && opts.center) this.#centerOn(n);
    this.#renderCard();
    if (n && opts.focusCard) {
      this.#root.querySelector<HTMLElement>("#card-title")?.focus({ preventScroll: true });
    } else if (!n && wasOpen) {
      const back = this.#returnFocus;
      this.#returnFocus = undefined;
      if (back && this.#root.contains(back)) back.focus({ preventScroll: true });
    }
    this.dispatchEvent(new CustomEvent("node-select", { detail: { node: n ? this.#graph!.nodes.find((x) => x.id === n.id) : null } }));
  }

  #neighbors(id: string): Link[] {
    return (this.#adj.get(id) ?? []).filter((x) => this.#vis.has(x.node.id));
  }

  get #years(): [number, number] | undefined {
    const ys = this.#nodes.filter((n) => n.type === "paper").map(year).filter(Boolean);
    return ys.length ? [Math.min(...ys), Math.max(...ys)] : undefined;
  }

  /** Recompute which nodes show, from the type filters and the year slider. */
  #computeVisible() {
    const until = this.#until;
    const per = this.#period;
    const paperOk = (p: ViewNode) => (until === undefined || (year(p) > 0 && year(p) <= until)) &&
      (!per || (year(p) >= per[0] && year(p) <= per[1]));
    const vis = new Set<string>();
    for (const n of this.#nodes) {
      if (this.#hidden.has(n.type)) continue;
      if (n.type === "paper") { if (paperOk(n)) vis.add(n.id); continue; }
      const papers = (this.#adj.get(n.id) ?? []).filter((x) => x.node.type === "paper").map((x) => x.node);
      if (papers.length === 0 || papers.some(paperOk)) vis.add(n.id);
    }
    this.#vis = vis;
  }

  #highlight(id?: string) {
    const svg = this.#svg;
    if (!svg) return;
    const near = new Set<string>();
    if (id) { near.add(id); for (const x of this.#neighbors(id)) near.add(x.node.id); }
    const nearPapers = [...near].filter((x) => this.#byId.get(x)?.type === "paper").length;
    svg.classed("focus", !!id);
    svg.selectAll<SVGGElement, ViewNode>(".nodes g.node")
      .classed("sel", (d) => d.id === id)
      .classed("near", (d) => near.has(d.id));
    svg.selectAll<SVGTextElement, ViewNode>(".labels text")
      .classed("sel", (d) => d.id === id)
      .classed("near", (d) => near.has(d.id) && (d.type !== "paper" || nearPapers <= 8 || d.id === id));
    svg.selectAll<SVGPathElement, GraphEdge>(".edges path")
      .classed("near", (e) => !!id && (e.source === id || e.target === id));
  }

  #applyHidden() {
    const svg = this.#svg;
    if (!svg) return;
    const v = this.#vis;
    svg.selectAll<SVGGElement, ViewNode>(".nodes g.node").classed("gone", (d) => !v.has(d.id));
    svg.selectAll<SVGTextElement, ViewNode>(".labels text").classed("gone", (d) => !v.has(d.id));
    svg.selectAll<SVGPathElement, GraphEdge>(".edges path").classed("gone", (e) => !v.has(e.source) || !v.has(e.target));
    const stats = this.#root.querySelector(".stats");
    if (stats) stats.innerHTML = this.#statsHtml();
  }

  // ================================================================ timeline

  #timelineHtml(): string {
    const ys = this.#years;
    if (!ys || ys[0] === ys[1] || this.#compact) return "";
    const v = this.#until ?? ys[1];
    return `<div class="timeline" part="timeline">
  <button type="button" class="play" aria-label="Play: show the network growing year by year">${PLAY}</button>
  <label class="sr" for="yr">Show papers up to year</label>
  <input id="yr" type="range" min="${ys[0]}" max="${ys[1]}" step="1" value="${v}" aria-valuetext="${this.#until ? `Up to ${v}` : "All years"}" />
  <output for="yr">${this.#until ? `Up to ${v}` : `All years`}</output>
</div>`;
  }

  #setUntil(y: number | undefined) {
    const ys = this.#years;
    if (!ys) return;
    this.#until = y === undefined || y >= ys[1] ? undefined : Math.max(ys[0], y);
    this.#computeVisible();
    this.#applyHidden();
    this.#renderList();
    if (this.#selected && !this.#vis.has(this.#selected)) this.#select(undefined);
    else { this.#highlight(this.#selected); if (this.#selected) this.#renderCard(); }
    const input = this.#root.querySelector<HTMLInputElement>("#yr");
    const out = this.#root.querySelector("output");
    const text = this.#until ? `Up to ${this.#until}` : "All years";
    if (input) { input.value = String(this.#until ?? ys[1]); input.setAttribute("aria-valuetext", text); }
    if (out) out.textContent = text;
  }

  #togglePlay() {
    if (this.#playTimer !== undefined) { this.#stopPlay(); return; }
    const ys = this.#years;
    if (!ys) return;
    if (this.#until === undefined) this.#setUntil(ys[0]);
    const btn = this.#root.querySelector<HTMLButtonElement>(".play");
    if (btn) { btn.innerHTML = PAUSE; btn.setAttribute("aria-label", "Pause"); }
    this.#playTimer = window.setInterval(() => {
      const next = (this.#until ?? ys[1]) + 1;
      this.#setUntil(next);
      if (this.#until === undefined) this.#stopPlay();
    }, 1100);
  }

  #stopPlay() {
    if (this.#playTimer !== undefined) clearInterval(this.#playTimer);
    this.#playTimer = undefined;
    const btn = this.#root.querySelector<HTMLButtonElement>(".play");
    if (btn) { btn.innerHTML = PLAY; btn.setAttribute("aria-label", "Play: show the network growing year by year"); }
  }

  // ================================================================ theme & export

  get #isDark(): boolean {
    const t = this.getAttribute("theme");
    return t === "dark" || (t !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  }

  #syncThemeButton() {
    const b = this.#root.querySelector<HTMLButtonElement>(".theme-btn");
    if (!b) return;
    const dark = this.#isDark;
    b.innerHTML = dark ? SUN : MOON;
    b.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
  }

  #toggleTheme() {
    const next = this.#isDark ? "light" : "dark";
    this.setAttribute("theme", next);
    this.dispatchEvent(new CustomEvent("theme-change", { detail: { theme: next } }));
  }

  #svgOptions() {
    const cs = getComputedStyle(this);
    const v = (k: string) => cs.getPropertyValue(k).trim() || undefined;
    return {
      theme: (this.#isDark ? "dark" : "light") as "dark" | "light",
      colors: {
        author: v("--rg-author"), paper: v("--rg-paper"), conference: v("--rg-conference"), journal: v("--rg-journal"), topic: v("--rg-topic"),
        self: v("--rg-self"), ink: v("--rg-ink"), surface: v("--rg-surface"),
      },
    };
  }

  #visibleGraph(): Graph | undefined {
    const g = this.#graph;
    if (!g) return undefined;
    return {
      ...g,
      meta: this.#layout === "timeline" ? g.meta : { ...g.meta, axis: undefined },
      nodes: g.nodes.filter((n) => this.#vis.has(n.id)).map((n) => ({ ...n, x: this.#byId.get(n.id)!.x, y: this.#byId.get(n.id)!.y })),
      edges: g.edges.filter((e) => this.#vis.has(e.source) && this.#vis.has(e.target)),
    };
  }

  /** A 1200×630 PNG for social media (rendered at 2x), in the colours on screen. */
  async toShareImage(): Promise<Blob | undefined> {
    const g = this.#visibleGraph();
    return g ? this.#rasterize(renderShareCard(g, this.#svgOptions()), 2) : undefined;
  }

  /** The visible graph as a standalone SVG, in the colours on screen right now. */
  toSVG(): string {
    const g = this.#visibleGraph();
    if (!g) return "";
    return renderSvg(g, {
      ...this.#svgOptions(),
      background: !this.hasAttribute("transparent"),
      title: true,
      axis: this.getAttribute("axis") !== "none" && this.#layout === "timeline",
    });
  }

  /** The visible graph as a PNG (2x resolution by default). */
  async toPNG(scale = 2): Promise<Blob> {
    return this.#rasterize(this.toSVG(), scale);
  }

  async #rasterize(svg: string, scale: number): Promise<Blob> {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    try {
      const img = new Image();
      await new Promise<void>((ok, err) => { img.onload = () => ok(); img.onerror = () => err(new Error("Could not render the image")); img.src = url; });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d")!;
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      return await new Promise<Blob>((ok, err) => canvas.toBlob((b) => (b ? ok(b) : err(new Error("PNG export failed"))), "image/png"));
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async #export(kind: "png" | "svg" | "share") {
    const name = (this.#graph?.meta.title ?? "research-network").normalize("NFD").replace(/[̀-ͯ]/g, "")
      .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "research-network";
    const announce = this.#root.querySelector("#announce")!;
    try {
      const blob = kind === "svg" ? new Blob([this.toSVG()], { type: "image/svg+xml" })
        : kind === "share" ? (await this.toShareImage())! : await this.toPNG();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = kind === "share" ? `${name}-share.png` : `${name}.${kind}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      announce.textContent = kind === "share" ? "Share image downloaded." : `${kind.toUpperCase()} image downloaded.`;
    } catch (e) {
      announce.textContent = `Could not create the image: ${(e as Error).message}`;
    }
  }

  #setMenu(open: boolean) {
    const menu = this.#root.querySelector<HTMLElement>(".menu");
    const btn = this.#root.querySelector<HTMLButtonElement>(".dl-btn");
    if (!menu || !btn) return;
    menu.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    if (open) menu.querySelector<HTMLButtonElement>("button")?.focus();
  }


  // ================================================================ card

  #renderCard() {
    const card = this.#root.querySelector<HTMLElement>(".card");
    if (!card) return;
    const n = this.#selected ? this.#byId.get(this.#selected) : undefined;
    if (!n) {
      card.classList.remove("open");
      setTimeout(() => { if (!this.#selected) card.hidden = true; }, 200);
      return;
    }
    card.innerHTML = `<button type="button" class="x" data-act="close" aria-label="Close details">×</button>` +
      (n.type === "paper" ? this.#paperCard(n) : n.type === "author" ? this.#authorCard(n) : n.type === "topic" ? this.#topicCard(n) : this.#venueCard(n));
    card.hidden = false;
    this.#positionCard();
    requestAnimationFrame(() => card.classList.add("open"));
  }

  #by(n: ViewNode, type: string): ViewNode[] {
    return this.#neighbors(n.id).filter((x) => x.node.type === type).map((x) => x.node);
  }

  #venueOf(n: ViewNode): ViewNode | undefined {
    return this.#neighbors(n.id).find((x) => x.edge.type === "published_in")?.node;
  }

  #paperKind(n: ViewNode): string {
    const a = n.attrs;
    if (a.form === "abstract") return "Talk or poster";
    if (a.preprint) return "Preprint";
    const venue = this.#venueOf(n);
    if (venue?.type === "journal") return "Journal article";
    if (venue?.type === "conference") return "Conference paper";
    return ({ phdthesis: "PhD thesis", mastersthesis: "Master's thesis", book: "Book", incollection: "Book chapter",
      inbook: "Book chapter", techreport: "Report", unpublished: "Manuscript" } as Record<string, string>)[String(a.entryType)] ?? "Publication";
  }

  #orderedAuthors(n: ViewNode): ViewNode[] {
    return this.#neighbors(n.id).filter((x) => x.node.type === "author")
      .sort((p, q) => Number(p.edge.attrs.position ?? 0) - Number(q.edge.attrs.position ?? 0)).map((x) => x.node);
  }

  #paperCard(n: ViewNode): string {
    const a = n.attrs;
    const authors = this.#orderedAuthors(n);
    const venue = this.#venueOf(n);
    const url = safeUrl(n.url);
    const arxiv = typeof a.arxiv === "string" ? `https://arxiv.org/abs/${a.arxiv.replace(/[^\w./-]/g, "")}` : undefined;
    const pub = [a.volume && `Vol. ${a.volume}`, a.number && `No. ${a.number}`, a.pages && `pp. ${a.pages}`].filter(Boolean).join(", ");
    const primaryLabel = a.doi ? "Read paper" : a.preprint ? "Read preprint" : "Open link";

    return `<div class="badge">${swatch("paper", 11)}${esc(this.#paperKind(n))}${a.year ? ` · ${esc(a.year)}` : ""}</div>
<h3 id="card-title" tabindex="-1">${esc(n.label)}</h3>
${authors.length ? `<h4>Authors</h4><div class="people">${authors.map((p) => this.#personChip(p)).join("")}${a.etAl ? `<span class="etal">and others</span>` : ""}</div>` : ""}
${venue ? `<h4>${venue.type === "journal" ? "Journal" : a.form === "abstract" ? "Presented at" : "Conference"}</h4>
  <button type="button" class="venue-btn" data-goto="${esc(venue.id)}">${swatch(venue.type)}<span>${esc(venue.label)}</span></button>
  ${venue.attrs.fullName ? `<span class="venue-full">${esc(venue.attrs.fullName)}</span>` : ""}` : ""}
${this.#chips(this.#by(n, "topic"), "Topics")}
${pub || a.publisher ? `<p class="facts" style="margin-top:12px">${pub ? `<span>${esc(pub)}</span>` : ""}${a.publisher ? `<span>${esc(a.publisher)}</span>` : ""}</p>` : ""}
<div class="actions">
  ${url ? `<a class="btn primary" href="${esc(url)}" target="_blank" rel="noopener">${primaryLabel} ${EXT}</a>` : ""}
  ${arxiv && arxiv !== url ? `<a class="btn" href="${esc(arxiv)}" target="_blank" rel="noopener">arXiv ${EXT}</a>` : ""}
  <button type="button" class="btn" data-act="cite">Copy citation</button>
  ${typeof a.bibtex === "string" ? `<button type="button" class="btn" data-act="bibtex">Copy BibTeX</button>` : ""}
</div>
${a.doi ? `<p class="facts" style="margin:10px 0 0"><span>DOI ${esc(a.doi)}</span></p>` : ""}`;
  }

  #authorCard(n: ViewNode): string {
    const papers = this.#by(n, "paper").sort((p, q) => year(q) - year(p) || p.label.localeCompare(q.label));
    const co = new Map<string, { node: ViewNode; k: number }>();
    for (const p of papers) for (const q of this.#by(p, "author")) {
      if (q.id === n.id) continue;
      const c = co.get(q.id) ?? { node: q, k: 0 };
      c.k++;
      co.set(q.id, c);
    }
    const coList = [...co.values()].sort((x, y) => (y.node.id === this.#self ? 1 : 0) - (x.node.id === this.#self ? 1 : 0) || y.k - x.k || x.node.label.localeCompare(y.node.label));
    const venues = new Set(papers.map((p) => this.#venueOf(p)?.id).filter(Boolean));
    const ys = papers.map(year).filter(Boolean);
    const span = ys.length ? (Math.min(...ys) === Math.max(...ys) ? `${ys[0]}` : `${Math.min(...ys)}–${Math.max(...ys)}`) : "";
    const isSelf = n.id === this.#self;
    const url = safeUrl(n.url);

    return `<div class="badge">${swatch(n.type, 11)}${n.attrs.organization ? "Organization" : isSelf ? "Author · this profile" : "Author"}</div>
<h3 id="card-title" tabindex="-1">${esc(n.label)}</h3>
<p class="facts"><span><b>${papers.length}</b> paper${papers.length === 1 ? "" : "s"}</span><span><b>${co.size}</b> coauthor${co.size === 1 ? "" : "s"}</span><span><b>${venues.size}</b> venue${venues.size === 1 ? "" : "s"}</span>${span ? `<span>${span}</span>` : ""}</p>
${this.#sparkline(papers)}
${coList.length ? `<h4>${isSelf ? "Collaborators" : "Coauthors"}</h4><div class="people">${coList.slice(0, 12).map((c) => this.#personChip(c.node, c.k)).join("")}${coList.length > 12 ? `<span class="etal">+${coList.length - 12} more</span>` : ""}</div>` : ""}
${this.#chips(this.#ranked(papers, (p) => this.#by(p, "topic")).slice(0, 8), "Topics", true)}
${this.#chips(this.#ranked(papers, (p) => [this.#venueOf(p)].filter((v): v is ViewNode => !!v)).slice(0, 1), "Most published in", true)}
${this.#paperRows(papers, isSelf || !this.#self ? "Papers" : "Papers in this record")}
${this.#profileLinks(n, url)}`;
  }

  /** Neighbours of a set of papers, ranked by how many of the papers they touch (ties by name). */
  #ranked(papers: ViewNode[], of: (p: ViewNode) => ViewNode[]): { node: ViewNode; k: number }[] {
    const m = new Map<string, { node: ViewNode; k: number }>();
    for (const p of papers) for (const x of of(p)) {
      const c = m.get(x.id) ?? { node: x, k: 0 };
      c.k++;
      m.set(x.id, c);
    }
    return [...m.values()].sort((a, b) => b.k - a.k || a.node.label.localeCompare(b.node.label));
  }

  #chips(items: (ViewNode | { node: ViewNode; k: number })[], heading: string, counts = false): string {
    if (!items.length) return "";
    const chips = items.map((it) => ("node" in it ? this.#personChip(it.node, counts ? it.k : undefined) : this.#personChip(it))).join("");
    return `<h4>${esc(heading)}</h4><div class="people">${chips}</div>`;
  }

  #topicCard(n: ViewNode): string {
    const papers = this.#by(n, "paper").sort((p, q) => year(q) - year(p) || p.label.localeCompare(q.label));
    const ys = papers.map(year).filter(Boolean);
    const span = ys.length ? (Math.min(...ys) === Math.max(...ys) ? `${ys[0]}` : `${Math.min(...ys)}–${Math.max(...ys)}`) : "";
    const people = this.#ranked(papers, (p) => this.#by(p, "author"));
    return `<div class="badge">${swatch(n.type, 11)}Topic${n.attrs.fromTitles ? " · from titles" : ""}</div>
<h3 id="card-title" tabindex="-1">${esc(n.label)}</h3>
<p class="facts"><span><b>${papers.length}</b> paper${papers.length === 1 ? "" : "s"}</span><span><b>${people.length}</b> author${people.length === 1 ? "" : "s"}</span>${span ? `<span>${span}</span>` : ""}</p>
${this.#sparkline(papers)}
${this.#chips(people.slice(0, 10), "People", true)}
${this.#paperRows(papers, "Papers on this topic")}`;
  }

  /** Homepage and researcher profiles, only when given in the aliases file. */
  #profileLinks(n: ViewNode, homepage?: string): string {
    const links = (n.attrs.links ?? {}) as Record<string, string>;
    const items: string[] = [];
    if (homepage) items.push(`<a class="btn primary" href="${esc(homepage)}" target="_blank" rel="noopener">Homepage ${EXT}</a>`);
    const names: [string, string][] = [["scholar", "Google Scholar"], ["orcid", "ORCID"], ["dblp", "DBLP"]];
    for (const [k, label] of names) {
      const u = safeUrl(links[k]);
      if (u) items.push(`<a class="btn" href="${esc(u)}" target="_blank" rel="noopener">${label} ${EXT}</a>`);
    }
    return items.length ? `<div class="actions">${items.join("")}</div>` : "";
  }

  #venueCard(n: ViewNode): string {
    const papers = this.#by(n, "paper").sort((p, q) => year(q) - year(p) || p.label.localeCompare(q.label));
    const ys = papers.map(year).filter(Boolean);
    const span = ys.length ? (Math.min(...ys) === Math.max(...ys) ? `${ys[0]}` : `${Math.min(...ys)}–${Math.max(...ys)}`) : "";
    const people = new Set(papers.flatMap((p) => this.#by(p, "author").map((a) => a.id)));
    const url = safeUrl(n.url);
    return `<div class="badge">${swatch(n.type, 11)}${esc(styleFor(n.type).label)}</div>
<h3 id="card-title" tabindex="-1">${esc(n.label)}</h3>
${n.attrs.fullName ? `<p class="sub">${esc(n.attrs.fullName)}</p>` : ""}
<p class="facts"><span><b>${papers.length}</b> paper${papers.length === 1 ? "" : "s"}</span><span><b>${people.size}</b> author${people.size === 1 ? "" : "s"}</span>${span ? `<span>${span}</span>` : ""}</p>
${this.#paperRows(papers, "Papers here")}
${url ? `<div class="actions"><a class="btn primary" href="${esc(url)}" target="_blank" rel="noopener">Venue website ${EXT}</a></div>` : ""}`;
  }

  #personChip(p: ViewNode, k?: number): string {
    const me = p.id === this.#self;
    return `<button type="button" class="person${me ? " me" : ""}" data-goto="${esc(p.id)}">${swatch(p.type, 10)}${esc(p.label)}${k && k > 1 ? `<span class="k" aria-label="${k} shared papers">${k}</span>` : ""}</button>`;
  }

  #paperRows(papers: ViewNode[], heading: string): string {
    if (!papers.length) return "";
    const LIMIT = 6;
    const rows = papers.map((p, i) => `<li${i >= LIMIT ? " hidden" : ""}><button type="button" data-goto="${esc(p.id)}">${swatch("paper", 10)}<span>${esc(p.label)}</span><span class="y">${esc(p.attrs.year ?? "")}</span></button></li>`).join("");
    return `<section><h4>${esc(heading)} · ${papers.length}</h4><ul class="rows">${rows}</ul>${papers.length > LIMIT ? `<button type="button" class="more" data-act="more">Show all ${papers.length}</button>` : ""}</section>`;
  }

  /** Papers per year, from the data. Hidden when there is only one year. */
  #sparkline(papers: ViewNode[]): string {
    const ys = papers.map(year).filter(Boolean);
    if (ys.length < 2) return "";
    const y0 = Math.min(...ys), y1 = Math.max(...ys);
    if (y0 === y1) return "";
    const counts = new Map<number, number>();
    for (const y of ys) counts.set(y, (counts.get(y) ?? 0) + 1);
    const max = Math.max(...counts.values());
    const n = y1 - y0 + 1, W = 320, H = 34, gap = 3;
    const bw = Math.max(2, (W - gap * (n - 1)) / n);
    let bars = "";
    for (let y = y0; y <= y1; y++) {
      const c = counts.get(y) ?? 0;
      const h = c ? Math.max(3, (c / max) * (H - 14)) : 1;
      bars += `<rect x="${((y - y0) * (bw + gap)).toFixed(1)}" y="${(H - 12 - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" opacity="${c ? 1 : 0.25}"><title>${y}: ${c} paper${c === 1 ? "" : "s"}</title></rect>`;
    }
    return `<svg class="spark" viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="Papers per year, ${y0} to ${y1}">${bars}<text x="0" y="${H}">${y0}</text><text x="${W}" y="${H}" text-anchor="end">${y1}</text></svg>`;
  }

  async #copyCitation(btn: HTMLElement) {
    const n = this.#selected ? this.#byId.get(this.#selected) : undefined;
    if (!n) return;
    const authors = this.#orderedAuthors(n).map((a) => a.label);
    const venue = this.#venueOf(n);
    const a = n.attrs;
    const text = [
      `${authors.join(", ")}${a.etAl ? ", et al." : ""}${a.year ? ` (${a.year})` : ""}.`,
      `${n.label}.`,
      venue ? `${venue.attrs.fullName ?? venue.label}.` : "",
      a.doi ? `https://doi.org/${a.doi}` : n.url ?? "",
    ].filter(Boolean).join(" ");
    this.#copy(btn, text, "Copy citation", "Citation copied.");
  }

  async #copy(btn: HTMLElement, text: string, label: string, done: string) {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch { /* clipboard unavailable */ }
    btn.textContent = ok ? "Copied ✓" : "Copy failed";
    this.#root.querySelector("#announce")!.textContent = ok ? done : "Could not copy to the clipboard.";
    setTimeout(() => { btn.textContent = label; }, 1600);
  }

  /** Place the card beside its node, or as a bottom sheet on small screens. */
  #positionCard() {
    const card = this.#root.querySelector<HTMLElement>(".card");
    const stage = this.#root.querySelector<HTMLElement>(".stage");
    const n = this.#selected ? this.#byId.get(this.#selected) : undefined;
    if (!card || !stage || !n || !this.#svg) return;
    const W = stage.clientWidth, H = stage.clientHeight;
    if (W < 560) { card.classList.add("sheet"); return; }
    card.classList.remove("sheet");
    const vp = this.#svg.select<SVGGElement>("g.viewport").node()!;
    const m = vp.getScreenCTM();
    if (!m) return;
    const pt = new DOMPoint(n.x, n.y).matrixTransform(m);
    const box = stage.getBoundingClientRect();
    const x = pt.x - box.left, y = pt.y - box.top;
    const cw = card.offsetWidth || 360, ch = card.offsetHeight || 300;
    const gap = 20 + n.r * 1.3 * this.#transform.k; // clear the (hover-scaled) node itself
    let left = x + gap;
    if (left + cw > W - 12) left = x - gap - cw;
    if (left < 12) left = Math.max(12, W - cw - 12);
    const top = Math.min(Math.max(12, y - ch / 3), Math.max(12, H - ch - 12));
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }

  // ================================================================ camera

  #centerOn(n: ViewNode) {
    if (this.#compact || !this.#svg) return;
    const vb = this.#svg.node()!.viewBox.baseVal;
    const k = Math.max(this.#transform.k, 1.25);
    // Bias left so the card, which opens to the right, has room; on small
    // screens the card is a bottom sheet, so bias upward instead.
    const narrow = this.#svg.node()!.clientWidth < 560;
    const cx = vb.x + vb.width * (narrow ? 0.5 : 0.32), cy = vb.y + vb.height * (narrow ? 0.25 : 0.5);
    this.#animateTo(zoomIdentity.translate(cx - n.x * k, cy - n.y * k).scale(k));
  }

  #animateTo(target: ZoomTransform, aroundCenter = false) {
    const svg = this.#svg, z = this.#zoom;
    if (!svg || !z || this.#compact) return;
    if (aroundCenter) {
      const vb = svg.node()!.viewBox.baseVal;
      const cx = vb.x + vb.width / 2, cy = vb.y + vb.height / 2;
      const t = this.#transform;
      const px = (cx - t.x) / t.k, py = (cy - t.y) / t.k;
      target = zoomIdentity.translate(cx - px * target.k, cy - py * target.k).scale(target.k);
    }
    const from = this.#transform;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { svg.call(z.transform, target); return; }
    const t0 = performance.now(), dur = 520;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / dur);
      const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      svg.call(z.transform, zoomIdentity
        .translate(from.x + (target.x - from.x) * e, from.y + (target.y - from.y) * e)
        .scale(from.k + (target.k - from.k) * e));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}

function year(n: { attrs: Record<string, unknown> }): number {
  return typeof n.attrs.year === "number" ? n.attrs.year : 0;
}
function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

if (!customElements.get("research-graph")) customElements.define("research-graph", ResearchGraph);
