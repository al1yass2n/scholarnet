/**
 * The scholarnet graph format.
 *
 * Nodes and edges are generic and typed, so new kinds of things (topics,
 * projects, students, institutions, courses, service roles...) can be added
 * later without changing the format. Consumers must ignore node and edge
 * types they do not know about.
 */

export const SCHEMA_VERSION = "scholarnet/1";

/** Node types produced from BibTeX today. Others are allowed. */
export type CoreNodeType = "author" | "paper" | "conference" | "journal";
/** Reserved for future extensions; listed so tooling can agree on names. */
export type FutureNodeType =
  | "topic"
  | "project"
  | "student"
  | "institution"
  | "course"
  | "service";
export type NodeType = CoreNodeType | FutureNodeType | (string & {});

/** Edge types produced from BibTeX today. Others are allowed. */
export type CoreEdgeType = "authored" | "published_in";
export type EdgeType = CoreEdgeType | (string & {});

export interface GraphNode {
  /** Stable id, prefixed by type, e.g. "author:smith-john". */
  id: string;
  type: NodeType;
  /** Display name. */
  label: string;
  /** Best external link for this node, if one is known. Never invented. */
  url?: string;
  /** Type-specific data (year, doi, bibtex key, aliases...). */
  attrs: Record<string, unknown>;
  /** Precomputed layout position (present in laid-out graphs). */
  x?: number;
  y?: number;
  /** Position in the optional timeline layout (papers placed by year). */
  tx?: number;
  ty?: number;
}

/** One column of the time axis: a single year, or a band of older years. */
export interface TimeBand {
  from: number;
  to: number;
  label: string;
  papers: number;
  /** Centre and extent in layout coordinates. */
  x: number;
  x0: number;
  x1: number;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  type: EdgeType;
  attrs: Record<string, unknown>;
}

export interface Graph {
  schema: typeof SCHEMA_VERSION;
  meta: {
    title?: string;
    /** Node id of the record's owner, if configured. */
    self?: string;
    generatedAt: string;
    /** Which subset this is: the full record or a curated view. */
    view: "full" | "home";
    /** Human-readable note on how a curated view was selected. */
    selection?: string;
    source?: string;
    /** Time axis for the timeline layout, when years were grouped into bands. */
    axis?: TimeBand[];
  };
  nodes: GraphNode[];
  edges: GraphEdge[];
}
