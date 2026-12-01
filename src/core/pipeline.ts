/**
 * The whole BibTeX-to-graph pipeline in one call, shared by the CLI and the
 * in-browser maker. Several files can be combined (lab or group graphs):
 * the same paper found in more than one file is kept once.
 */
import { parseBibtex, type BibParseResult } from "./bibtex.js";
import { addTopics, type TopicOptions } from "./topics.js";
import { buildGraph, type BuildResult } from "./build.js";
import type { AliasConfig } from "./config.js";
import { curate, type CurateOptions } from "./curate.js";
import { layoutGraph } from "./layout.js";
import { renderReview } from "./review.js";
import type { Graph } from "./schema.js";

export interface BibSource { name: string; text: string }

export interface PipelineOptions {
  config?: AliasConfig;
  miscVenues?: boolean;
  bibtex?: boolean;
  home?: CurateOptions;
  /** Topic nodes: off unless asked for (source "keywords" or "titles"). */
  topics?: TopicOptions;
  now?: Date;
}

export interface PipelineResult {
  parse: BibParseResult;
  result: BuildResult;
  full: Graph;
  home: Graph;
  review: string;
  source: string;
}

export function combineSources(sources: BibSource[]): BibParseResult {
  const many = sources.length > 1;
  const entries: BibParseResult["entries"] = [];
  const errors: BibParseResult["errors"] = [];
  for (const s of sources) {
    const p = parseBibtex(s.text);
    for (const e of p.entries) entries.push({ ...e, source: s.name });
    for (const e of p.errors) errors.push({ ...e, message: many ? `${s.name}: ${e.message}` : e.message });
  }
  return { entries, errors };
}

export function buildFromBibtex(sources: BibSource[], opts: PipelineOptions = {}): PipelineResult {
  const parse = combineSources(sources);
  const source = sources.map((s) => s.name).join(", ");
  const result = buildGraph(parse.entries, {
    config: opts.config ?? {}, source, miscVenues: opts.miscVenues, bibtex: opts.bibtex, now: opts.now,
  });
  if (opts.topics && (opts.topics.source ?? "keywords") !== "off") addTopics(result.graph, opts.topics);
  const full = layoutGraph(result.graph, { width: 1200, height: 760 });
  const home = layoutGraph(curate(result.graph, opts.home ?? {}), { width: 1000, height: 560 });
  return { parse, result, full, home, review: renderReview(result, parse, source), source };
}
