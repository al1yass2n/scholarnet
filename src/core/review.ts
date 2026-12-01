/** Render the review report as Markdown for a human to act on. */
import type { BibParseResult } from "./bibtex.js";
import type { BuildResult, ReviewKind } from "./build.js";

const SECTIONS: { title: string; kinds: ReviewKind[]; help: string }[] = [
  {
    title: "Possibly the same person",
    kinds: ["author-initials", "author-diacritics", "author-typo"],
    help: "These names were **not** merged. If they are the same person, add an `aliases` entry; if they are different people, add a `distinct` entry so they stop appearing here. Paste under `authors:` in your aliases file.",
  },
  {
    title: "Possibly the same venue",
    kinds: ["venue-similar", "venue-acronym-conflict"],
    help: "These venues were **not** merged. Paste a suggestion under `venues:` in your aliases file to resolve it.",
  },
  { title: "Duplicates", kinds: ["duplicate", "duplicate-key", "paper-duplicate"], help: "Entries with the same DOI are the same work, so only the first is kept. When several files are combined, entries in different files with the same title and year are also one paper. Within one file, entries that only share a title are both kept (for example a talk and a later paper); remove one from the .bib if they are the same work." },
  { title: "Skipped or reinterpreted entries", kinds: ["skipped", "unknown-type"], help: "" },
  { title: "Entries without a conference or journal", kinds: ["no-venue"], help: "Preprints, theses, reports and books are shown as papers without a venue link. Nothing was invented for them." },
  { title: "Incomplete entries", kinds: ["missing-authors", "missing-year", "missing-title", "self-not-found", "invalid-link"], help: "These are still shown, with what information there is." },
];

export function renderReview(result: BuildResult, parse: BibParseResult, source = "input.bib"): string {
  const { graph, review, merges } = result;
  const count = (t: string) => graph.nodes.filter((n) => n.type === t).length;
  const lines: string[] = [];
  lines.push(`# scholarnet review: ${source}`, "");
  lines.push(
    `Built ${count("paper")} papers, ${count("author")} authors, ${count("conference")} conferences and ${count("journal")} journals ` +
    `with ${graph.edges.length} links.`, "",
  );
  const actionable = review.filter((r) => r.kind.startsWith("author-") || r.kind.startsWith("venue-")).length;
  lines.push(actionable
    ? `**${actionable} name${actionable === 1 ? "" : "s"} need${actionable === 1 ? "s" : ""} your decision.** Nothing ambiguous was merged automatically.`
    : "No ambiguous names found.", "");

  if (parse.errors.length) {
    lines.push("## BibTeX parse errors", "", "These entries were skipped:", "");
    for (const e of parse.errors) lines.push(`- line ${e.line}: ${e.message}`);
    lines.push("");
  }
  for (const s of SECTIONS) {
    const items = review.filter((r) => s.kinds.includes(r.kind));
    if (!items.length) continue;
    lines.push(`## ${s.title} (${items.length})`, "");
    if (s.help) lines.push(s.help, "");
    for (const it of items) {
      lines.push(`- ${it.message}`);
      if (it.suggestion) lines.push("", "  ```yaml", ...it.suggestion.split("\n").map((l) => `  ${l}`), "  ```", "");
    }
    lines.push("");
  }
  if (merges.length) {
    lines.push(`## Merged automatically (${merges.length})`, "", "For your information. These spellings were treated as one node:", "");
    for (const m of merges) lines.push(`- **${m.label}** (${m.reason}): ${m.variants.map((v) => `"${v}"`).join(", ")}`);
    lines.push("");
  }
  return lines.join("\n");
}
