# scholarnet reference

Everything you can set: the web component, the command line, the graph format and the JavaScript API. For how to prepare your data, see the [guide](guide.md).

## Web component: `<research-graph>`

```html
<script type="module" src="/research/research-graph.js"></script>

<!-- Full view: graph, legend filters, year slider, search list, details card -->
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
| `palette` | `default`, `sunset`, `forest` or `mono` (shapes still tell types apart in print) |
| `transparent` | No background, so the graph sits directly on your page |
| `header` | `none` hides the built-in title and summary |
| `credit` | `none` hides the small "Made with scholarnet · Build your own" link in the corner. It's shown by default and links to this repository. |
| `list` | `closed` starts with the side list hidden. Visitors show or hide it with the tab on the list's edge, and their choice is remembered. |
| `layout` | `timeline` (opt-in) places papers left to right by year, with a year axis. Long records group older years into bands such as 2001–05; click a year or drag along the axis to show only that period. The default is a plain network layout. |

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
  --rg-font-display: "Source Serif 4", Georgia, serif;
}
```

Parts are exposed for deeper styling: `::part(root)`, `::part(header)`, `::part(stage)`, `::part(card)`, `::part(panel)`. Use `header="none"` to hide the built-in title and summary.

**Behaviour.** The default layout is a network: people, papers and venues settle by what they connect to, so close collaborators and favourite venues sit near you. Hover highlights a node's neighbours; click opens its card. Esc closes the card and returns focus. Animations are skipped for visitors who prefer reduced motion. Your own node (`self`) gets a soft halo.

**Matching your site.** Pick a `palette`, add `transparent`, then override any colour with the CSS variables above. Exports use exactly the colours on screen. Visitors can switch light/dark with the moon/sun button; the element fires `theme-change`, so your site can follow along.

**Methods.** `element.setLayout("network" | "timeline")`, `element.toSVG()` returns the visible graph as an SVG string, `await element.toPNG(scale)` returns a PNG `Blob`, and `await element.toShareImage()` returns a 2400×1260 PNG `Blob` sized for social previews. The `data` property holds the loaded graph.

**Events.** `theme-change` (detail `{ theme }`), `list-toggle` (detail `{ open }`), `layout-change`, `node-select` fires with `event.detail.node` (or `null`), and `graph-load` fires when data is ready. Call `element.select("author:doe-jane")` to select a node from your own code.

### Hugo, Jekyll, WordPress and others

Step-by-step guides with ready-made files for Hugo (Wowchemy, Hugo Blox), Jekyll (al-folio) and WordPress are in [embedding.md](embedding.md).

## Command line

```
scholarnet check <file.bib> [--fix] [--strict]
  Lists entries that break the recommended format, with a fix for each.
  Exits 1 on errors (with --strict, on warnings too). --fix asks for missing values.

scholarnet <file.bib> [more.bib ...] [options]

  -o, --out <dir>         output directory (default ./scholarnet-out)
  -a, --aliases <file>    aliases YAML (default: aliases.yaml next to the .bib)
      --self <name>       your name as it appears in the .bib, e.g. "Doe, Jane"
      --title <text>      title shown on the graph
      --member <name>     lab graphs: highlight a member (repeatable)
      --home <mode>       auto | featured | recent
      --since <year>      homepage: only papers from this year on
      --max <n>           homepage: at most n papers
      --theme <t>         home.svg theme: light | dark
      --palette <name>    default | sunset | forest | mono
      --topics <source>   add topic nodes (off by default): keywords | titles
      --no-bibtex         don't include each entry's BibTeX (hides "Copy BibTeX")
      --no-misc-venues    don't link talks and posters (@misc) to the event in howpublished
      --no-input          never ask questions, even in a terminal
      --strict            exit with code 2 if data is missing or a name needs a decision (useful in CI)
```

## The graph format

`graph.json` uses generic typed nodes and edges, so new kinds of things can be added without changing the format:

```json
{
  "schema": "scholarnet/1",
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

Positions (`x`, `y`) are precomputed with a seeded layout, so the picture is the same on every visit and loads instantly. `tx`, `ty` hold the optional timeline layout, and `meta.axis` its year columns when older years are grouped into bands.

`examples/synthetic-large.bib` is synthetic test data (a 25-year career with about 250 invented papers) for checking how larger records look. Regenerate it with `node scripts/make-synthetic.mjs`.

## Library use

```js
import { buildFromBibtex, checkBibtex, parseBibtex, renderSvg, renderShareCard } from "scholarnet";

const { full, home, review } = buildFromBibtex(
  [{ name: "refs.bib", text: bibText }],
  { config: { self: "Doe, Jane" }, home: { since: 2020 } },
);
const svg = renderSvg(home);            // static picture of the homepage graph
const card = renderShareCard(full);     // 1200×630 share image (SVG)
const { issues } = checkBibtex(parseBibtex(bibText)); // same as `scholarnet check`
```

Lower-level pieces are exported too: `parseBibtex`, `buildGraph`, `curate`, `layoutGraph`, `renderStandaloneHtml`, `renderReview`.
