# bib2graph

Turn a BibTeX file into an interactive research network you can embed in any website.

![A research network: authors, papers, conferences and journals, with one paper selected](docs/screenshot.png)

bib2graph reads your `.bib` file and builds a graph with four kinds of nodes: **authors**, **papers**, **conferences** and **journals**. Authors link to the papers they wrote, and papers link to the conference or journal where they appeared. You get:

- **`<research-graph>`**, a web component that works in any site (plain HTML, Hugo, Jekyll, Astro, WordPress, Quarto...). It shows the graph next to a searchable, keyboard-accessible list. Selecting a node highlights its connections and offers its link (DOI, paper URL, homepage or venue website) when the data has one.
- **A curated homepage graphic**, as a compact embed or a static `home.svg`.
- **A review report** listing names that *might* be the same person or venue. bib2graph never merges by guessing. You decide, in a small aliases file.

Every node and link comes from your data. Nothing is added for visual effect.

> Status: early prototype (v0.1). The data format and attributes may still change.

## Quick start

```sh
git clone https://github.com/al1yass2n/bib2graph && cd bib2graph
npm install && npm run build
node dist/cli.js path/to/my.bib --self "Doe, Jane" -o site/research
```

This writes:

| File | What it is |
|---|---|
| `graph.json` | The full graph |
| `graph.home.json` | The curated graph for your homepage |
| `home.svg` | A static picture of the curated graph |
| `index.html` | A standalone page with the full interactive graph (works offline, from a single file) |
| `research-graph.js` | The web component, for embedding |
| `review.md` | Names that need your decision, and what was merged automatically |

Try it on the sample data with `npm run demo`, then open `demo/index.html` through a local server (for example `npx serve demo`).

## Embedding

```html
<script type="module" src="/research/research-graph.js"></script>

<!-- Full view: graph, legend filters, search list, details panel -->
<research-graph src="/research/graph.json"></research-graph>

<!-- Homepage: compact graphic with a link to the full view -->
<research-graph src="/research/graph.home.json" view="compact" full-view-href="/research/"></research-graph>
```

| Attribute | Meaning |
|---|---|
| `src` | URL of a graph JSON file. You can instead put the JSON inside a child `<script type="application/json">`, or set the `.data` property from JavaScript. |
| `view` | `full` (default) or `compact` |
| `theme` | `auto` (default, follows the visitor's system), `light` or `dark` |
| `labels` | How many of the most connected people and venues are labelled |
| `full-view-href` | Compact view only: link to the full graph |

**Styling.** Override CSS custom properties on the element to match your site:

```css
research-graph {
  --rg-height: 640px;
  --rg-surface: #fffdf8;
  --rg-ink: #222;
  --rg-author: #257de0;
  --rg-paper: #3a3a3a;
  --rg-conference: #f47230;
  --rg-journal: #00b894;
  --rg-self: #f2a600;
  --rg-font: "Inter", sans-serif;
}
```

Parts are exposed for deeper styling: `::part(root)`, `::part(stage)`, `::part(panel)`, `::part(details)`.

**Events.** `node-select` fires with `event.detail.node` (or `null`), and `graph-load` fires when data is ready. Call `element.select("author:doe-jane")` to select a node from your own code.

### Hugo, Jekyll and others

Copy the output folder into your site's static files (`static/` in Hugo, the site root in Jekyll, `public/` in Astro), then paste the HTML above into a page or template. No build plugin is needed.

## Names: merging, and the review report

bib2graph merges two spellings only when they are clearly the same:

- **People**: identical after decoding LaTeX and ignoring case, periods and name order. `M{\"u}ller, Lena` and `Lena Müller` are one person. `J. Doe` and `Jane Doe` are **not** merged automatically. They're listed in `review.md`.
- **Venues**: identical after removing years, edition numbers and "Proceedings of", or sharing an acronym that your own entries state, for example `International Conference on Machine Learning (ICML)`.

Everything else that looks similar goes to `review.md`: abbreviated given names, accent-only differences, last names one letter apart, and venues with very similar names. Each item comes with a YAML snippet. Paste it into `aliases.yaml` to resolve it:

```yaml
title: "Jane Doe — Research"
self: "Doe, Jane"          # your node is highlighted

authors:
  - name: "Doe, Jane"
    aliases: ["Doe, J.", "Doe, Jane A."]   # same person
    url: https://janedoe.example
  - name: "Smith, John"
    distinct: ["Smith, J."]                # different people: stop flagging

venues:
  - name: NeurIPS
    type: conference
    fullName: Conference on Neural Information Processing Systems
    aliases: ["Advances in Neural Information Processing Systems"]
    url: https://neurips.cc
```

The CLI picks up `aliases.yaml` next to your `.bib` automatically, or use `--aliases path`.

Preprints (arXiv and similar), theses and reports appear as papers with no venue link, since they weren't published in a conference or journal.

## Homepage curation

Mark papers for the homepage in BibTeX with `featured = {true}` or a `featured` keyword:

```bibtex
@inproceedings{doe2024agents,
  ...
  featured = {true}
}
```

If no entry is featured, the homepage shows the 15 most recent papers. Options:

```
--home featured|recent|auto   how to choose papers (default auto)
--since 2020                  only papers from 2020 on
--max 10                      at most 10 papers
```

The curated graph always includes the real authors and venues of the chosen papers, and nothing else.

## CLI reference

```
bib2graph <file.bib> [options]

  -o, --out <dir>         output directory (default ./bib2graph-out)
  -a, --aliases <file>    aliases YAML (default: aliases.yaml next to the .bib)
      --self <name>       your name as it appears in the .bib, e.g. "Doe, Jane"
      --title <text>      title shown on the graph
      --home <mode>       auto | featured | recent
      --since <year>      homepage: only papers from this year on
      --max <n>           homepage: at most n papers
      --theme <t>         home.svg theme: light | dark
      --strict            exit with code 2 if anything needs review (useful in CI)
```

## The graph format

`graph.json` uses generic typed nodes and edges, so new kinds of things can be added without changing the format:

```json
{
  "schema": "bib2graph/1",
  "meta": { "title": "...", "self": "author:doe-jane", "view": "full", "generatedAt": "..." },
  "nodes": [
    { "id": "author:doe-jane", "type": "author", "label": "Jane Doe", "url": "https://...", "attrs": { "paperCount": 15 }, "x": 512.3, "y": 288.1 },
    { "id": "paper:doe2020uncertainty", "type": "paper", "label": "Uncertainty-Aware Retrieval", "attrs": { "year": 2020, "doi": "..." } },
    { "id": "conference:neurips", "type": "conference", "label": "NeurIPS", "attrs": { "fullName": "..." } }
  ],
  "edges": [
    { "id": "...", "source": "author:doe-jane", "target": "paper:doe2020uncertainty", "type": "authored", "attrs": { "position": 1 } },
    { "id": "...", "source": "paper:doe2020uncertainty", "target": "conference:neurips", "type": "published_in", "attrs": { "year": 2020 } }
  ]
}
```

Node types reserved for future versions: `topic`, `project`, `student`, `institution`, `course`, `service`. The web component already draws unknown types with a neutral style, lists them and lets you filter them, so a graph with extra types still works.

Positions (`x`, `y`) are precomputed with a seeded layout, so the picture is the same on every visit and loads instantly. Papers drift left to right by year, so the graph also reads as a timeline.

## Library use

```js
import { parseBibtex, buildGraph, curate, layoutGraph, renderSvg } from "bib2graph";

const { entries } = parseBibtex(bibText);
const { graph, review } = buildGraph(entries, { config: { self: "Doe, Jane" } });
const home = layoutGraph(curate(graph, { since: 2020 }));
```

## Development

```sh
npm install
npm test           # unit tests
npm run typecheck
npm run build      # dist/cli.js, dist/index.js, dist/research-graph.js
npm run demo       # builds demo/out from examples/sample.bib
```

The sample bibliography in `examples/` is fictional and exists to exercise the name handling.

## License

MIT
