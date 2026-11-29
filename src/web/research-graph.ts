/**
 * <research-graph> — an embeddable, framework-free view of a bib2graph graph.
 *
 *   <script type="module" src="research-graph.js"></script>
 *   <research-graph src="graph.json"></research-graph>
 *   <research-graph src="graph.home.json" view="compact" full-view-href="/research"></research-graph>
 *
 * Attributes
 *   src             URL of a graph JSON file (or put JSON in a child <script type="application/json">)
 *   view            "full" (default): graph + searchable list + details. "compact": graph only, list on demand.
 *   theme           "auto" (default), "light" or "dark"
 *   labels          how many of the most connected nodes to label (default 10 full, 6 compact)
 *   full-view-href  compact view only: link to the page with the full graph
 *
 * The searchable list is the primary, keyboard-accessible way to navigate.
 * Selecting a list item and clicking its node do the same thing.
 */
import { select, type Selection } from "d3-selection";
import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from "d3-zoom";
import { layoutGraph, nodeRadius, placeLabels } from "../core/layout.js";
import type { Graph, GraphEdge, GraphNode } from "../core/schema.js";
import { SELF_RING, TYPE_STYLES, shapePath, styleFor } from "../core/style.js";
import { arc, summary } from "../core/svg.js";

type SVGSel<T extends SVGElement = SVGElement> = Selection<T, unknown, null, undefined>;

interface ViewNode extends GraphNode {
  x: number;
  y: number;
  degree: number;
  r: number;
}

const CORE_TYPES = ["author", "paper", "conference", "journal"];

const CSS = /* css */ `
:host {
  --rg-surface: #ffffff;
  --rg-ink: #1f1f1f;
  --rg-ink-2: #5f5f5f;
  --rg-line: rgba(31, 31, 31, 0.14);
  --rg-line-strong: rgba(31, 31, 31, 0.55);
  --rg-focus: #257de0;
  ${Object.values(TYPE_STYLES).map((s) => `${s.cssVar}: ${s.light};`).join("\n  ")}
  --rg-other: #8a8a8a;
  ${SELF_RING.cssVar}: ${SELF_RING.light};
  --rg-font: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --rg-radius: 10px;
  --rg-height: 560px;
  display: block;
  color: var(--rg-ink);
  font: 14px/1.45 var(--rg-font);
}
:host([theme="dark"]) { ${darkVars()} }
@media (prefers-color-scheme: dark) { :host(:not([theme="light"])) { ${darkVars()} } }
:host([view="compact"]) { --rg-height: 380px; }

* { box-sizing: border-box; }
.rg { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 0; background: var(--rg-surface);
  border-radius: var(--rg-radius); overflow: hidden; min-height: var(--rg-height); }
:host([view="compact"]) .rg { grid-template-columns: minmax(0, 1fr); }
:host([view="compact"]) .rg.list-open { grid-template-columns: minmax(0, 1fr) 280px; }
@media (max-width: 720px) { .rg, :host([view="compact"]) .rg.list-open { grid-template-columns: 1fr; } .side { border-left: 0; border-top: 1px solid var(--rg-line); max-height: 420px; } }

.stage { position: relative; min-height: var(--rg-height); }
svg.graph { position: absolute; inset: 0; width: 100%; height: 100%; display: block; cursor: grab; touch-action: none; }
svg.graph:active { cursor: grabbing; }
.edges path { vector-effect: non-scaling-stroke; fill: none; stroke: var(--rg-line); stroke-width: 1; transition: stroke 160ms, stroke-opacity 160ms; }
.edges path.abstract { stroke-dasharray: 3 3; }
.nodes g { cursor: pointer; transition: opacity 200ms; }
.nodes path.shape { stroke: var(--rg-surface); stroke-width: 1.5; }
.nodes circle.hit { fill: transparent; }
.nodes circle.self { fill: none; stroke: var(${SELF_RING.cssVar}); stroke-width: 2; }
.labels text { font-size: calc(11.5px * var(--s, 1)); fill: var(--rg-ink); paint-order: stroke; stroke: var(--rg-surface);
  stroke-width: calc(3px * var(--s, 1)); stroke-linejoin: round; text-anchor: middle; pointer-events: none; transition: opacity 200ms; }
svg:not(.focus) .labels text.crowded { opacity: 0; }
svg.narrow:not(.focus) .labels text.always:not(.key) { opacity: 0; }
.labels text.minor { fill: var(--rg-ink-2); font-size: calc(10.5px * var(--s, 1)); opacity: 0; }

.focus .nodes g { opacity: 0.16; }
.focus .nodes g.near, .focus .nodes g.sel { opacity: 1; }
.focus .edges path { stroke-opacity: 0.25; }
.focus .edges path.near { stroke: var(--rg-line-strong); stroke-opacity: 1; stroke-width: 1.4; }
.focus .labels text { opacity: 0; }
.focus .labels text.near, .focus .labels text.sel { opacity: 1; }
.nodes g.sel path.shape { stroke: var(--rg-ink); stroke-width: 2; }

.legend { position: absolute; left: 12px; top: 12px; display: flex; flex-wrap: wrap; gap: 6px; }
.chip { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px 3px 7px; border-radius: 999px;
  border: 1px solid var(--rg-line); background: var(--rg-surface); color: var(--rg-ink); font: inherit; font-size: 12px; cursor: pointer; }
.chip[aria-pressed="false"] { color: var(--rg-ink-2); text-decoration: line-through; }
.chip[aria-pressed="false"] svg { opacity: 0.35; }
.chip .n { color: var(--rg-ink-2); font-variant-numeric: tabular-nums; }
.tools { position: absolute; right: 12px; bottom: 12px; display: flex; gap: 4px; }
.tools button, .caption a, .caption button { font: inherit; font-size: 12px; }
.tools button { width: 30px; height: 30px; border-radius: 8px; border: 1px solid var(--rg-line); background: var(--rg-surface); color: var(--rg-ink); cursor: pointer; }
.caption { position: absolute; left: 12px; bottom: 12px; display: flex; gap: 12px; align-items: center; color: var(--rg-ink-2); font-size: 12px; }
.caption a, .caption button { color: var(--rg-ink); background: none; border: 0; padding: 0; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
.tip { position: absolute; pointer-events: none; background: var(--rg-ink); color: var(--rg-surface); padding: 4px 8px;
  border-radius: 6px; font-size: 12px; max-width: 280px; transform: translate(-50%, calc(-100% - 10px)); opacity: 0; transition: opacity 120ms; }
.tip.show { opacity: 1; }

.side { border-left: 1px solid var(--rg-line); display: flex; flex-direction: column; min-height: 0; max-height: var(--rg-height); }
:host([view="compact"]) .rg:not(.list-open) .side { display: none; }
.search { padding: 12px 12px 8px; }
.search label { display: block; font-size: 12px; color: var(--rg-ink-2); margin-bottom: 4px; }
.search input { width: 100%; padding: 7px 10px; border-radius: 8px; border: 1px solid var(--rg-line-strong); background: var(--rg-surface); color: var(--rg-ink); font: inherit; }
.count { font-size: 12px; color: var(--rg-ink-2); padding: 0 12px 6px; }
ul[role="listbox"] { list-style: none; margin: 0; padding: 0 6px 8px; overflow: auto; flex: 1 1 auto; min-height: 120px; }
li.group { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--rg-ink-2); padding: 10px 8px 4px; }
li[role="option"] { display: flex; gap: 8px; align-items: baseline; padding: 5px 8px; border-radius: 6px; cursor: pointer; }
li[role="option"] svg { flex: none; transform: translateY(1px); }
li[role="option"] .meta { margin-left: auto; color: var(--rg-ink-2); font-size: 12px; font-variant-numeric: tabular-nums; padding-left: 6px; }
li[role="option"].active { outline: 2px solid var(--rg-focus); outline-offset: -2px; }
li[role="option"][aria-selected="true"] { background: color-mix(in srgb, var(--rg-focus) 14%, transparent); }
.details { border-top: 1px solid var(--rg-line); padding: 12px; overflow: auto; max-height: 50%; flex: none; }
.details:empty { display: none; }
.details h3 { margin: 0 0 2px; font-size: 15px; line-height: 1.3; }
.details .kind { font-size: 12px; color: var(--rg-ink-2); margin: 0 0 8px; display: flex; align-items: center; gap: 6px; }
.details .open { display: inline-block; margin: 2px 0 10px; color: var(--rg-focus); }
.details h4 { margin: 10px 0 4px; font-size: 12px; color: var(--rg-ink-2); font-weight: 600; }
.details ul { list-style: none; margin: 0; padding: 0; }
.details li button { font: inherit; text-align: left; background: none; border: 0; padding: 2px 0; color: var(--rg-ink); cursor: pointer; display: flex; gap: 6px; align-items: baseline; }
.details li button:hover { text-decoration: underline; }
.details .close { float: right; font: inherit; font-size: 12px; background: none; border: 0; color: var(--rg-ink-2); cursor: pointer; }
:focus-visible { outline: 2px solid var(--rg-focus); outline-offset: 2px; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.error { padding: 16px; color: var(--rg-ink-2); }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
`;

function darkVars(): string {
  return `--rg-surface: #191919; --rg-ink: #efefef; --rg-ink-2: #9c9c9c;
    --rg-line: rgba(239, 239, 239, 0.14); --rg-line-strong: rgba(239, 239, 239, 0.6); --rg-focus: #338ced;
    ${Object.values(TYPE_STYLES).map((s) => `${s.cssVar}: ${s.dark};`).join(" ")}
    ${SELF_RING.cssVar}: ${SELF_RING.dark};`;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function swatch(type: string, size = 12): string {
  const st = styleFor(type);
  const color = `var(${st.cssVar}, var(--rg-other))`;
  return `<svg width="${size}" height="${size}" viewBox="${-size / 2} ${-size / 2} ${size} ${size}" aria-hidden="true"><path d="${shapePath(type, size * 0.36)}" fill="${color}"/></svg>`;
}

/** Only http(s) and mailto links are rendered. */
function safeUrl(u: unknown): string | undefined {
  return typeof u === "string" && /^(https?:|mailto:)/i.test(u) ? u : undefined;
}

export class ResearchGraph extends HTMLElement {
  static observedAttributes = ["src", "view", "labels", "full-view-href"];

  #graph?: Graph;
  #nodes: ViewNode[] = [];
  #byId = new Map<string, ViewNode>();
  #adj = new Map<string, { node: ViewNode; edge: GraphEdge }[]>();
  #hidden = new Set<string>();
  #selected?: string;
  #active = -1;
  #options: ViewNode[] = [];
  #root: ShadowRoot;
  #svg?: SVGSel<SVGSVGElement>;
  #zoom?: ZoomBehavior<SVGSVGElement, unknown>;
  #transform: ZoomTransform = zoomIdentity;
  #loadToken = 0;
  #resize?: ResizeObserver;

  constructor() {
    super();
    this.#root = this.attachShadow({ mode: "open" });
  }

  /** Set graph data directly instead of using `src`. */
  set data(g: Graph) { this.#setGraph(g); }
  get data(): Graph | undefined { return this.#graph; }

  /** Select a node by id (or clear with undefined). */
  select(id?: string) { this.#select(id, { center: true }); }

  disconnectedCallback() {
    this.#resize?.disconnect();
  }

  connectedCallback() {
    if (!this.#graph) this.#load();
  }

  attributeChangedCallback(name: string, oldV: string | null, newV: string | null) {
    if (oldV === newV || !this.isConnected) return;
    if (name === "src") this.#load();
    else if (this.#graph) this.#render();
  }

  get #compact() { return this.getAttribute("view") === "compact"; }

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
      this.#root.innerHTML = `<style>${CSS}</style><div class="error" role="alert">Could not load the research graph (${esc(String((err as Error).message ?? err))}).</div>`;
    }
  }

  #setGraph(g: Graph) {
    if (!g || !Array.isArray(g.nodes) || !Array.isArray(g.edges)) throw new Error("Not a bib2graph graph");
    const laid = g.nodes.every((n) => typeof n.x === "number" && typeof n.y === "number") ? g : layoutGraph(g);
    const degree = new Map<string, number>();
    for (const e of laid.edges) {
      degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
      degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
    }
    this.#graph = laid;
    this.#nodes = laid.nodes.map((n) => {
      const d = degree.get(n.id) ?? 0;
      return { ...n, x: n.x!, y: n.y!, degree: d, r: nodeRadius(n.type, d) };
    });
    this.#byId = new Map(this.#nodes.map((n) => [n.id, n]));
    this.#adj = new Map(this.#nodes.map((n) => [n.id, []]));
    for (const e of laid.edges) {
      const a = this.#byId.get(e.source), b = this.#byId.get(e.target);
      if (!a || !b) continue;
      this.#adj.get(a.id)!.push({ node: b, edge: e });
      this.#adj.get(b.id)!.push({ node: a, edge: e });
    }
    this.#selected = undefined;
    this.#render();
    this.dispatchEvent(new CustomEvent("graph-load", { detail: { graph: laid } }));
  }

  // ---------------------------------------------------------------- render

  #render() {
    const g = this.#graph!;
    const compact = this.#compact;
    const types = [...new Set(this.#nodes.map((n) => n.type))].sort(
      (a, b) => (CORE_TYPES.indexOf(a) + 99) % 99 - (CORE_TYPES.indexOf(b) + 99) % 99,
    );
    const counts = (t: string) => this.#nodes.filter((n) => n.type === t).length;
    const title = g.meta.title ?? "Research network";
    const href = safeUrl(this.getAttribute("full-view-href")) ?? (this.getAttribute("full-view-href")?.startsWith("/") ? this.getAttribute("full-view-href")! : undefined);

    this.#root.innerHTML = `<style>${CSS}</style>
<div class="rg" part="root">
  <div class="stage" part="stage">
    <svg class="graph" role="img" aria-label="${esc(title)}. ${esc(summary(g))} Use the list to explore it with a keyboard.">
      <g class="viewport"><g class="edges"></g><g class="nodes"></g><g class="labels"></g></g>
    </svg>
    ${compact ? "" : `<div class="legend" role="group" aria-label="Show or hide node types">${types.map((t) =>
      `<button type="button" class="chip" data-type="${esc(t)}" aria-pressed="${!this.#hidden.has(t)}">${swatch(t)}${esc(styleFor(t).plural)} <span class="n">${counts(t)}</span></button>`).join("")}</div>`}
    ${compact ? `<div class="caption">${href ? `<a href="${esc(href)}" part="full-link">Explore the full network</a>` : ""}<button type="button" class="toggle-list" aria-expanded="false">Browse as a list</button></div>`
      : `<div class="tools"><button type="button" data-zoom="in" aria-label="Zoom in">+</button><button type="button" data-zoom="out" aria-label="Zoom out">−</button><button type="button" data-zoom="reset" aria-label="Reset view">⟲</button></div>`}
    <div class="tip" aria-hidden="true"></div>
  </div>
  <aside class="side" part="panel" aria-label="${esc(title)}: list">
    <div class="search">
      <label for="q">Search people, papers and venues</label>
      <input id="q" type="search" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="list" aria-autocomplete="list" />
    </div>
    <div class="count" aria-live="polite"></div>
    <ul id="list" role="listbox" aria-label="Nodes"></ul>
    <section class="details" part="details" aria-live="polite"></section>
  </aside>
  <div class="sr" aria-live="polite" id="announce"></div>
</div>`;

    this.#drawGraph();
    this.#bindControls();
    this.#renderList();
    this.#applyFocus();
  }

  #drawGraph() {
    const svgEl = this.#root.querySelector<SVGSVGElement>("svg.graph")!;
    const svg = select(svgEl);
    this.#svg = svg;
    const vp = svg.select<SVGGElement>("g.viewport");

    // Fit the precomputed layout into the box.
    const xs = this.#nodes.map((n) => n.x), ys = this.#nodes.map((n) => n.y);
    const padX = 90, padY = 30;
    const minX = Math.min(...xs) - padX, maxX = Math.max(...xs) + padX;
    const minY = Math.min(...ys) - padY - (this.#compact ? 20 : 56), maxY = Math.max(...ys) + padY;
    svg.attr("viewBox", `${minX} ${minY} ${maxX - minX} ${maxY - minY}`);

    const edges = this.#graph!.edges.filter((e) => this.#byId.has(e.source) && this.#byId.has(e.target));
    vp.select(".edges").selectAll("path").data(edges).join("path")
      .attr("data-s", (e) => e.source).attr("data-t", (e) => e.target)
      .classed("abstract", (e) => e.attrs?.form === "abstract")
      .attr("d", (e) => {
        const a = this.#byId.get(e.source)!, b = this.#byId.get(e.target)!;
        return arc(a.x, a.y, b.x, b.y);
      });

    // Draw venues and authors above papers so big nodes stay clickable.
    const order = (n: ViewNode) => (n.type === "paper" ? 0 : 1);
    const nodeSel = vp.select(".nodes").selectAll<SVGGElement, ViewNode>("g")
      .data([...this.#nodes].sort((a, b) => order(a) - order(b)), (d) => d.id).join("g")
      .attr("data-id", (d) => d.id)
      .attr("transform", (d) => `translate(${d.x},${d.y})`);
    // Keep marks and labels at a constant on-screen size, whatever the box size.
    const fitScale = () => {
      const vb = svgEl.viewBox.baseVal, w = svgEl.clientWidth, h = svgEl.clientHeight;
      if (!w || !h || !vb.width) return;
      const s = Math.max(vb.width / w, vb.height / h);
      svgEl.style.setProperty("--s", String(s));
      svgEl.classList.toggle("narrow", w < 560);
      nodeSel.attr("transform", (d) => `translate(${d.x},${d.y}) scale(${s})`);
      vp.selectAll<SVGTextElement, ViewNode>(".labels text").attr("y", (d) => d.y - (d.r + 6) * s);
      // Hide default labels that would overlap a more important one.
      const shown = placeLabels(
        ranked.filter((n) => always.has(n.id))
          .sort((a, b) => (b.id === this.#graph!.meta.self ? 1 : 0) - (a.id === this.#graph!.meta.self ? 1 : 0))
          .map((n) => ({ id: n.id, x: n.x, y: n.y - (n.r + 6) * s, text: n.label.length > 36 ? n.label.slice(0, 35) : n.label })),
        11.5 * s,
      );
      vp.selectAll<SVGTextElement, ViewNode>(".labels text").classed("crowded", (d) => always.has(d.id) && !shown.has(d.id));
    };
    this.#resize?.disconnect();
    this.#resize = new ResizeObserver(fitScale);
    this.#resize.observe(svgEl);
    nodeSel.append("circle").attr("class", "hit").attr("r", (d) => Math.max(d.r + 4, 10));
    nodeSel.filter((d) => d.id === this.#graph!.meta.self).append("circle").attr("class", "self").attr("r", (d) => d.r + 4);
    nodeSel.append("path").attr("class", "shape").attr("d", (d) => shapePath(d.type, d.r))
      .attr("fill", (d) => `var(${styleFor(d.type).cssVar}, var(--rg-other))`);

    // Labels: self + most connected non-paper nodes; others appear on selection.
    const ranked = this.#nodes.filter((n) => n.type !== "paper").sort((a, b) => b.degree - a.degree);
    const nLabels = Number(this.getAttribute("labels") ?? (ranked.length <= 30 ? ranked.length : this.#compact ? 8 : 14));
    const always = new Set(ranked.slice(0, nLabels).map((n) => n.id));
    if (this.#graph!.meta.self) always.add(this.#graph!.meta.self);
    // On narrow screens only the few most connected nodes keep a label.
    const key = new Set(ranked.slice(0, 5).map((n) => n.id));
    if (this.#graph!.meta.self) key.add(this.#graph!.meta.self);
    vp.select(".labels").selectAll("text").data(this.#nodes).join("text")
      .attr("data-id", (d) => d.id)
      .attr("class", (d) => (key.has(d.id) ? "always key" : always.has(d.id) ? "always" : "minor"))
      .attr("x", (d) => d.x).attr("y", (d) => d.y - d.r - 6)
      .text((d) => (d.label.length > 36 ? d.label.slice(0, 34).trimEnd() + "…" : d.label));

    const tip = this.#root.querySelector<HTMLDivElement>(".tip")!;
    const stage = this.#root.querySelector<HTMLDivElement>(".stage")!;
    nodeSel
      .on("click", (ev: MouseEvent, d) => { ev.stopPropagation(); this.#select(this.#selected === d.id ? undefined : d.id); })
      .on("pointerenter", (ev: PointerEvent, d) => {
        const box = stage.getBoundingClientRect();
        tip.textContent = `${d.label} · ${styleFor(d.type).label}`;
        tip.style.left = `${ev.clientX - box.left}px`;
        tip.style.top = `${ev.clientY - box.top}px`;
        tip.classList.add("show");
        if (!this.#selected) this.#highlight(d.id);
      })
      .on("pointerleave", () => { tip.classList.remove("show"); if (!this.#selected) this.#highlight(undefined); });
    svg.on("click", () => this.#select(undefined));

    this.#zoom = zoom<SVGSVGElement, unknown>().scaleExtent([0.5, 8])
      .filter((ev: Event) => (ev.type === "wheel" ? (ev as WheelEvent).ctrlKey || (ev as WheelEvent).metaKey || !this.#compact : !(ev as MouseEvent).button))
      .on("zoom", (ev) => { this.#transform = ev.transform; vp.attr("transform", ev.transform.toString()); });
    if (!this.#compact) svg.call(this.#zoom);
    else svg.style("cursor", "default");
    vp.attr("transform", this.#transform.toString());

    this.#applyHidden();
    this.#entrance(nodeSel);
  }

  /** A subtle reveal, oldest papers first. Skipped when reduced motion is requested. */
  #entrance(nodeSel: Selection<SVGGElement, ViewNode, any, unknown>) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const years = this.#nodes.map((n) => (n.attrs.year as number) ?? 0).filter(Boolean);
    const y0 = Math.min(...years), y1 = Math.max(...years);
    nodeSel.each(function (d) {
      const y = typeof d.attrs.year === "number" ? d.attrs.year : (d.attrs.firstYear as number) ?? y1;
      const delay = y1 > y0 ? ((y - y0) / (y1 - y0)) * 500 : 0;
      this.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, delay, easing: "ease-out", fill: "backwards" });
    });
  }

  #bindControls() {
    const r = this.#root;
    r.querySelectorAll<HTMLButtonElement>(".chip").forEach((b) =>
      b.addEventListener("click", () => {
        const t = b.dataset.type!;
        if (this.#hidden.has(t)) this.#hidden.delete(t); else this.#hidden.add(t);
        b.setAttribute("aria-pressed", String(!this.#hidden.has(t)));
        if (this.#selected && this.#hidden.has(this.#byId.get(this.#selected)!.type)) this.#selected = undefined;
        this.#applyHidden();
        this.#renderList();
        this.#applyFocus();
      }));
    r.querySelectorAll<HTMLButtonElement>("[data-zoom]").forEach((b) =>
      b.addEventListener("click", () => {
        const k = b.dataset.zoom;
        if (k === "reset") this.#animateTo(zoomIdentity);
        else this.#animateTo(this.#transform.scale(k === "in" ? 1.4 : 1 / 1.4), true);
      }));
    const toggle = r.querySelector<HTMLButtonElement>(".toggle-list");
    toggle?.addEventListener("click", () => {
      const open = r.querySelector(".rg")!.classList.toggle("list-open");
      toggle.setAttribute("aria-expanded", String(open));
      toggle.textContent = open ? "Hide list" : "Browse as a list";
      if (open) r.querySelector<HTMLInputElement>("#q")!.focus();
    });

    const input = r.querySelector<HTMLInputElement>("#q")!;
    input.addEventListener("input", () => { this.#active = -1; this.#renderList(); });
    input.addEventListener("keydown", (ev) => {
      const n = this.#options.length;
      if (ev.key === "ArrowDown") { ev.preventDefault(); this.#setActive(Math.min(n - 1, this.#active + 1)); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); this.#setActive(Math.max(0, this.#active - 1)); }
      else if (ev.key === "Home" && ev.ctrlKey) { ev.preventDefault(); this.#setActive(0); }
      else if (ev.key === "End" && ev.ctrlKey) { ev.preventDefault(); this.#setActive(n - 1); }
      else if (ev.key === "Enter") {
        ev.preventDefault();
        const opt = this.#options[this.#active >= 0 ? this.#active : 0];
        if (opt) this.#select(opt.id, { center: true });
      } else if (ev.key === "Escape") {
        if (input.value) { input.value = ""; this.#renderList(); }
        else this.#select(undefined);
      }
    });
    r.querySelector("#list")!.addEventListener("click", (ev) => {
      const li = (ev.target as Element).closest<HTMLLIElement>("li[role=option]");
      if (li) { this.#select(li.dataset.id, { center: true }); input.focus(); }
    });
  }

  // ---------------------------------------------------------------- list

  #renderList() {
    const r = this.#root;
    const input = r.querySelector<HTMLInputElement>("#q")!;
    const terms = fold(input.value).split(/\s+/).filter(Boolean);
    const matches = (n: ViewNode) => {
      const hay = fold([n.label, n.attrs.fullName, n.attrs.year, ...((n.attrs.variants as string[]) ?? [])].filter(Boolean).join(" "));
      return terms.every((t) => hay.includes(t));
    };
    const visible = this.#nodes.filter((n) => !this.#hidden.has(n.type) && matches(n));
    const groups = new Map<string, ViewNode[]>();
    for (const n of visible) groups.set(n.type, [...(groups.get(n.type) ?? []), n]);
    const typeOrder = [...groups.keys()].sort((a, b) => (CORE_TYPES.indexOf(a) + 99) % 99 - (CORE_TYPES.indexOf(b) + 99) % 99);

    this.#options = [];
    let html = "";
    for (const t of typeOrder) {
      const items = groups.get(t)!.sort((a, b) =>
        t === "paper" ? ((b.attrs.year as number) ?? 0) - ((a.attrs.year as number) ?? 0) || a.label.localeCompare(b.label)
          : b.degree - a.degree || a.label.localeCompare(b.label));
      const gid = `g-${t}`;
      html += `<li class="group" role="presentation" id="${gid}">${esc(styleFor(t).plural)} (${items.length})</li>`;
      for (const n of items) {
        this.#options.push(n);
        const meta = n.type === "paper" ? (n.attrs.year ?? "") : `${n.attrs.paperCount ?? n.degree}`;
        const metaLabel = n.type === "paper" ? "" : ` (${meta} paper${meta === "1" || meta === 1 ? "" : "s"})`;
        html += `<li role="option" id="o-${cssId(n.id)}" data-id="${esc(n.id)}" aria-selected="${n.id === this.#selected}" aria-describedby="${gid}" aria-label="${esc(n.label + (n.type === "paper" && meta ? `, ${meta}` : metaLabel))}">${swatch(n.type)}<span>${esc(n.label)}</span><span class="meta" aria-hidden="true">${esc(String(meta))}</span></li>`;
      }
    }
    r.querySelector("#list")!.innerHTML = html || `<li class="group" role="presentation">No matches</li>`;
    r.querySelector(".count")!.textContent = terms.length
      ? `${visible.length} match${visible.length === 1 ? "" : "es"}`
      : `${visible.length} items`;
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
    const li = r.querySelector<HTMLLIElement>(`#o-${cssId(n.id)}`);
    li?.classList.add("active");
    input.setAttribute("aria-activedescendant", `o-${cssId(n.id)}`);
    if (scroll) li?.scrollIntoView({ block: "nearest" });
    if (!this.#selected) this.#highlight(n.id);
  }

  // ---------------------------------------------------------------- selection

  #select(id?: string, opts: { center?: boolean } = {}) {
    if (id && !this.#byId.has(id)) return;
    this.#selected = id;
    this.#root.querySelectorAll('li[role=option]').forEach((li) =>
      li.setAttribute("aria-selected", String((li as HTMLElement).dataset.id === id)));
    this.#applyFocus();
    this.#renderDetails();
    const n = id ? this.#byId.get(id) : undefined;
    this.#root.querySelector("#announce")!.textContent = n
      ? `Selected ${styleFor(n.type).label.toLowerCase()} ${n.label}, ${this.#neighbors(n.id).length} connections.`
      : "Selection cleared.";
    if (n && opts.center) this.#centerOn(n);
    this.dispatchEvent(new CustomEvent("node-select", { detail: { node: n ? this.#graph!.nodes.find((x) => x.id === n.id) : null } }));
  }

  #neighbors(id: string) {
    return (this.#adj.get(id) ?? []).filter((x) => !this.#hidden.has(x.node.type));
  }

  #applyFocus() {
    this.#highlight(this.#selected);
  }

  #highlight(id?: string) {
    const svg = this.#svg;
    if (!svg) return;
    const near = new Set<string>();
    if (id) { near.add(id); for (const x of this.#neighbors(id)) near.add(x.node.id); }
    svg.classed("focus", !!id);
    const nearPapers = [...near].filter((x) => this.#byId.get(x)?.type === "paper").length;
    svg.selectAll<SVGGElement, ViewNode>(".nodes g")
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
    const h = this.#hidden;
    svg.selectAll<SVGGElement, ViewNode>(".nodes g").style("display", (d) => (h.has(d.type) ? "none" : null));
    svg.selectAll<SVGTextElement, ViewNode>(".labels text").style("display", (d) => (h.has(d.type) ? "none" : null));
    svg.selectAll<SVGPathElement, GraphEdge>(".edges path").style("display", (e) =>
      h.has(this.#byId.get(e.source)!.type) || h.has(this.#byId.get(e.target)!.type) ? "none" : null);
  }

  #renderDetails() {
    const box = this.#root.querySelector<HTMLElement>(".details")!;
    const n = this.#selected ? this.#byId.get(this.#selected) : undefined;
    if (!n) { box.innerHTML = ""; return; }
    if (this.#compact) {
      const rg = this.#root.querySelector(".rg")!;
      if (!rg.classList.contains("list-open")) this.#root.querySelector<HTMLButtonElement>(".toggle-list")?.click();
    }
    const st = styleFor(n.type);
    const a = n.attrs;
    const facts: string[] = [];
    if (n.type === "paper") {
      if (a.year) facts.push(String(a.year));
      if (a.entryType === "phdthesis") facts.push("PhD thesis");
      if (a.form === "abstract") facts.push("Talk, poster or abstract");
      if (a.arxiv) facts.push(`arXiv ${esc(String(a.arxiv))}`);
    } else if (a.paperCount !== undefined) {
      facts.push(`${a.paperCount} paper${a.paperCount === 1 ? "" : "s"}`);
      if (a.firstYear) facts.push(a.firstYear === a.lastYear ? String(a.firstYear) : `${a.firstYear}–${a.lastYear}`);
    }
    if (a.fullName) facts.unshift(esc(String(a.fullName)));
    const url = safeUrl(n.url);
    const linkText = n.type === "paper" ? (a.doi ? "Open DOI" : "Open paper")
      : n.type === "author" ? "Visit homepage" : "Visit venue website";

    const groups = new Map<string, ViewNode[]>();
    for (const { node } of this.#neighbors(n.id)) groups.set(node.type, [...(groups.get(node.type) ?? []), node]);
    if (n.type === "author") {
      // Coauthors are two steps away (author → paper → author); list them for convenience.
      const co = new Map<string, ViewNode>();
      for (const { node: p } of this.#neighbors(n.id)) for (const { node: q } of this.#neighbors(p.id)) if (q.type === "author" && q.id !== n.id) co.set(q.id, q);
      if (co.size) groups.set("coauthor", [...co.values()]);
    }
    const sections = [...groups].map(([t, list]) => {
      const heading = t === "coauthor" ? "Coauthors" : styleFor(t).plural;
      const items = list.sort((x, y) => ((y.attrs.year as number) ?? 0) - ((x.attrs.year as number) ?? 0) || x.label.localeCompare(y.label))
        .map((m) => `<li><button type="button" data-goto="${esc(m.id)}">${swatch(m.type, 10)}<span>${esc(m.label)}${m.type === "paper" && m.attrs.year ? ` <span style="color:var(--rg-ink-2)">${m.attrs.year}</span>` : ""}</span></button></li>`).join("");
      return `<h4>${esc(heading)} (${list.length})</h4><ul>${items}</ul>`;
    }).join("");

    box.innerHTML = `<button type="button" class="close" aria-label="Clear selection">Clear</button>
<h3>${esc(n.label)}</h3>
<p class="kind">${swatch(n.type)}${esc(st.label)}${facts.length ? ` · ${facts.join(" · ")}` : ""}</p>
${url ? `<a class="open" href="${esc(url)}" target="_blank" rel="noopener">${linkText} ↗</a>` : ""}
${sections}`;
    box.querySelector(".close")!.addEventListener("click", () => this.#select(undefined));
    box.querySelectorAll<HTMLButtonElement>("[data-goto]").forEach((b) =>
      b.addEventListener("click", () => this.#select(b.dataset.goto, { center: true })));
  }

  // ---------------------------------------------------------------- camera

  #centerOn(n: ViewNode) {
    if (this.#compact || !this.#svg) return;
    const vb = this.#svg.node()!.viewBox.baseVal;
    const k = Math.max(this.#transform.k, 1.4);
    const cx = vb.x + vb.width / 2, cy = vb.y + vb.height / 2;
    this.#animateTo(zoomIdentity.translate(cx - n.x * k, cy - n.y * k).scale(k));
  }

  #animateTo(target: ZoomTransform, aroundCenter = false) {
    const svg = this.#svg, z = this.#zoom;
    if (!svg || !z) return;
    if (aroundCenter) {
      const vb = svg.node()!.viewBox.baseVal;
      const cx = vb.x + vb.width / 2, cy = vb.y + vb.height / 2;
      const t = this.#transform;
      const px = (cx - t.x) / t.k, py = (cy - t.y) / t.k;
      target = zoomIdentity.translate(cx - px * target.k, cy - py * target.k).scale(target.k);
    }
    const from = this.#transform;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { svg.call(z.transform, target); return; }
    const t0 = performance.now(), dur = 380;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      svg.call(z.transform, zoomIdentity
        .translate(from.x + (target.x - from.x) * e, from.y + (target.y - from.y) * e)
        .scale(from.k + (target.k - from.k) * e));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}

function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
const ids = new Map<string, string>();
/** Stable, collision-free DOM id for a node id. */
function cssId(id: string): string {
  let v = ids.get(id);
  if (!v) { v = `n${ids.size}`; ids.set(id, v); }
  return v;
}

if (!customElements.get("research-graph")) customElements.define("research-graph", ResearchGraph);
