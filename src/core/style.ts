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
