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
};

/** Fallback for node types added in the future (topics, projects, ...). */
export const FALLBACK_STYLE: TypeStyle = {
  label: "Other", plural: "Other", shape: symbolCircle, light: "#8a8a8a", dark: "#9c9c9c", cssVar: "--rg-other",
};

export const SELF_RING = { light: "#f2a600", dark: "#d28e05", cssVar: "--rg-self" };

export function styleFor(type: string): TypeStyle {
  return TYPE_STYLES[type] ?? { ...FALLBACK_STYLE, label: cap(type), plural: cap(type) + "s" };
}

/** SVG path for a node of the given type and radius (area-matched across shapes). */
export function shapePath(type: string, r: number): string {
  const style = styleFor(type);
  const area = Math.PI * r * r * (style.shape === symbolTriangle ? 1.35 : 1);
  return symbol(style.shape, area)() ?? "";
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface PaletteColors {
  author: string;
  paper: string;
  conference: string;
  journal: string;
  self: string;
}

/**
 * Colour presets. Each categorical set was checked for colour-blind and
 * normal-vision separation (all pairs) in both modes; shapes still carry the
 * type, so "mono" stays readable in print.
 */
export const PALETTES: Record<string, { light: PaletteColors; dark: PaletteColors }> = {
  default: {
    light: { author: "#257de0", paper: "#3a3a3a", conference: "#f47230", journal: "#00b894", self: "#f2a600" },
    dark: { author: "#338ced", paper: "#d6d6d6", conference: "#e76624", journal: "#00a888", self: "#d28e05" },
  },
  sunset: {
    light: { author: "#e24d8b", paper: "#3a3a3a", conference: "#f2a600", journal: "#257de0", self: "#6a4ce2" },
    dark: { author: "#e24d8b", paper: "#d6d6d6", conference: "#d28e05", journal: "#338ced", self: "#9887ef" },
  },
  forest: {
    light: { author: "#008a17", paper: "#3a3a3a", conference: "#6a4ce2", journal: "#e24d8b", self: "#f2a600" },
    dark: { author: "#0aac23", paper: "#d6d6d6", conference: "#9887ef", journal: "#e24d8b", self: "#d28e05" },
  },
  mono: {
    light: { author: "#2b2b2e", paper: "#8a8a90", conference: "#55555b", journal: "#55555b", self: "#2b2b2e" },
    dark: { author: "#ececef", paper: "#8d8d95", conference: "#b4b4bb", journal: "#b4b4bb", self: "#ececef" },
  },
};
