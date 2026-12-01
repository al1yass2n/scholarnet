/**
 * Visual vocabulary shared by the static SVG and the web component.
 * Type is encoded twice, by color and by shape, so identity never relies on
 * color alone. Colors are overridable with CSS custom properties.
 */
import { symbol, symbolCircle, symbolDiamond, symbolSquare, symbolTriangle, type SymbolType } from "d3-shape";

export interface TypeStyle {
  label: string;
  plural: string;
  shape: SymbolType;
  light: string;
  dark: string;
  cssVar: string;
}

export const TYPE_STYLES: Record<string, TypeStyle> = {
  author:     { label: "Author",     plural: "Authors",     shape: symbolCircle,   light: "#257de0", dark: "#338ced", cssVar: "--rg-author" },
  paper:      { label: "Paper",      plural: "Papers",      shape: symbolSquare,   light: "#3a3a3a", dark: "#d6d6d6", cssVar: "--rg-paper" },
  conference: { label: "Conference", plural: "Conferences", shape: symbolTriangle, light: "#f47230", dark: "#e76624", cssVar: "--rg-conference" },
  journal:    { label: "Journal",    plural: "Journals",    shape: symbolDiamond,  light: "#00b894", dark: "#00a888", cssVar: "--rg-journal" },
  topic:      { label: "Topic",      plural: "Topics",      shape: symbolTriangle, light: "#8e6bd8", dark: "#a48ae6", cssVar: "--rg-topic" },
};

/** Fallback for node types added in the future (topics, projects, ...). */
export const FALLBACK_STYLE: TypeStyle = {
  label: "Other", plural: "Other", shape: symbolCircle, light: "#8a8a8a", dark: "#9c9c9c", cssVar: "--rg-other",
};

export const SELF_RING = { light: "#f2a600", dark: "#d28e05", cssVar: "--rg-self" };

export function styleFor(type: string): TypeStyle {
  return TYPE_STYLES[type] ?? { ...FALLBACK_STYLE, label: cap(type), plural: cap(type) + "s" };
}

/** Polygon with softly rounded corners (quadratic curves at each vertex). */
function roundedPolygon(pts: [number, number][], round: number): string {
  const n = pts.length;
  const f = (v: number) => +v.toFixed(2);
  let d = "";
  for (let i = 0; i < n; i++) {
    const [x, y] = pts[i], [px, py] = pts[(i - 1 + n) % n], [nx, ny] = pts[(i + 1) % n];
    const a: [number, number] = [x + (px - x) * round, y + (py - y) * round];
    const b: [number, number] = [x + (nx - x) * round, y + (ny - y) * round];
    d += `${i ? "L" : "M"}${f(a[0])},${f(a[1])}Q${f(x)},${f(y)} ${f(b[0])},${f(b[1])}`;
  }
  return d + "Z";
}

/**
 * SVG path for a node of the given type and radius. Shapes are area-matched
 * to a circle of radius r, so size still means the same thing across types:
 * people are circles, papers rounded squares, conferences hexagons and
 * journals rounded diamonds.
 */
export function shapePath(type: string, r: number): string {
  switch (type) {
    case "author": return symbol(symbolCircle, Math.PI * r * r)() ?? "";
    case "paper": {
      const h = (r * Math.sqrt(Math.PI)) / 2;
      return roundedPolygon([[-h, -h], [h, -h], [h, h], [-h, h]], 0.3);
    }
    case "conference": {
      const R = r * Math.sqrt((2 * Math.PI) / (3 * Math.sqrt(3))) * 1.12;
      return roundedPolygon(Array.from({ length: 6 }, (_, i) => {
        const t = (Math.PI / 3) * i;
        return [R * Math.cos(t), R * Math.sin(t)] as [number, number];
      }), 0.18);
    }
    case "journal": {
      // Kept a little under area-matched, so the tall tips don't reach the label above.
      return roundedPolygon([[0, -r * 1.22], [r * 1.08, 0], [0, r * 1.22], [-r * 1.08, 0]], 0.2);
    }
    case "topic": {
      const R = r * 1.45;
      return roundedPolygon([0, 1, 2].map((i) => {
        const t = -Math.PI / 2 + (2 * Math.PI / 3) * i;
        return [R * Math.cos(t), R * Math.sin(t) + r * 0.2] as [number, number];
      }), 0.22);
    }
    default: {
      const style = styleFor(type);
      return symbol(style.shape, Math.PI * r * r * (style.shape === symbolTriangle ? 1.35 : 1))() ?? "";
    }
  }
}

/** Papers that aren't formally published (preprints, talks, posters, manuscripts) are drawn outlined. */
export function isInformal(attrs: Record<string, unknown>): boolean {
  return attrs.preprint === true || attrs.form === "abstract" || attrs.entryType === "unpublished";
}

/** Smallest author radius that shows initials inside the circle. */
export const INITIALS_MIN_R = 9;
/** Initials go on at most this many of the most connected people, so big graphs stay calm. */
export const INITIALS_MAX = 10;

/** Ids of the people whose circles carry initials. */
export function initialsSet<T extends { id: string; type: string; label: string }>(nodes: T[], radius: (n: T) => number): Set<string> {
  return new Set(nodes.filter((n) => n.type === "author" && radius(n) >= INITIALS_MIN_R && initials(n.label) !== "")
    .sort((a, b) => radius(b) - radius(a)).slice(0, INITIALS_MAX).map((n) => n.id));
}

/**
 * Initials for a person's label: first letter of the first and last word
 * ("Sofía García" → "SG"). Organizations and single names give one or two
 * letters. Returns "" when there is nothing letter-like to show.
 */
export function initials(label: string): string {
  const words = label.replace(/[(),.]/g, " ").split(/\s+/).filter((w) => /\p{L}/u.test(w));
  if (!words.length) return "";
  const first = (w: string) => w.match(/\p{L}/u)![0].toUpperCase();
  return words.length === 1 ? first(words[0]) : first(words[0]) + first(words[words.length - 1]);
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface PaletteColors {
  author: string;
  paper: string;
  conference: string;
  journal: string;
  topic: string;
  self: string;
}

/**
 * Colour presets. Each categorical set was checked for colour-blind and
 * normal-vision separation (all pairs) in both modes; shapes still carry the
 * type, so "mono" stays readable in print.
 */
export const PALETTES: Record<string, { light: PaletteColors; dark: PaletteColors }> = {
  default: {
    light: { author: "#257de0", paper: "#3a3a3a", conference: "#f47230", journal: "#00b894", topic: "#8e6bd8", self: "#f2a600" },
    dark: { author: "#338ced", paper: "#d6d6d6", conference: "#e76624", journal: "#00a888", topic: "#a48ae6", self: "#d28e05" },
  },
  sunset: {
    light: { author: "#e24d8b", paper: "#3a3a3a", conference: "#f2a600", journal: "#257de0", topic: "#0f9d9a", self: "#6a4ce2" },
    dark: { author: "#e24d8b", paper: "#d6d6d6", conference: "#d28e05", journal: "#338ced", topic: "#1db8b4", self: "#9887ef" },
  },
  forest: {
    light: { author: "#008a17", paper: "#3a3a3a", conference: "#6a4ce2", journal: "#e24d8b", topic: "#b86e00", self: "#f2a600" },
    dark: { author: "#0aac23", paper: "#d6d6d6", conference: "#9887ef", journal: "#e24d8b", topic: "#e0951e", self: "#d28e05" },
  },
  mono: {
    light: { author: "#2b2b2e", paper: "#8a8a90", conference: "#55555b", journal: "#55555b", topic: "#77777d", self: "#2b2b2e" },
    dark: { author: "#ececef", paper: "#8d8d95", conference: "#b4b4bb", journal: "#b4b4bb", topic: "#9a9aa1", self: "#ececef" },
  },
};
