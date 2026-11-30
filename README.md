# bib2graph

Turn a BibTeX file into an interactive research network you can embed in any website.

**[Make yours in the browser](https://al1yass2n.github.io/scholarnet/make.html)** (nothing is uploaded) · **[Live demo](https://al1yass2n.github.io/scholarnet/)** · [Stress test with 250 synthetic papers](https://al1yass2n.github.io/scholarnet/large.html)

![A research network: authors, papers, conferences and journals, with one paper selected](docs/screenshot.png)

bib2graph reads your `.bib` file and builds a graph with four kinds of nodes: **authors**, **papers**, **conferences** and **journals**. Authors link to the papers they wrote, and papers link to the conference or journal where they appeared. You get:

- **`<research-graph>`**, a web component that works in any site (plain HTML, Hugo, Jekyll, Astro, WordPress, Quarto...). It shows the graph next to a searchable, keyboard-accessible list. Clicking a node opens a details card:
  - **Paper**: kind (journal article, conference paper, talk or poster, preprint...), authors in order, venue, volume and pages, a **Read paper** link (DOI, URL or arXiv), **Copy citation** and **Copy BibTeX**.
  - **Author**: papers per year, coauthors ranked by shared papers, every paper, and homepage, Google Scholar, ORCID and DBLP links when you provide them.
  - **Venue**: full name, papers published there, website link.

  Every item in a card is clickable, so visitors can keep walking through your record.
- **A year slider** with a play button that filters the network year by year, so visitors can watch it grow.
- **Themes**: light and dark (with a toggle for visitors), four colour presets, or your site's own colours.
- **One-click export** of what's on screen as PNG (slides, documents), SVG (print, CVs) or a 1200×630 share image for X, LinkedIn and Mastodon.
- **Lab and group graphs** from several members' `.bib` files, with each shared paper shown once.
- **A curated homepage graphic**, as a compact embed or a static `home.svg`.
- **A review report** listing names that *might* be the same person or venue. bib2graph never merges by guessing. You decide, in a small aliases file.

Every node and link comes from your data. Nothing is added for visual effect.

> Status: early prototype (v0.1). The data format and attributes may still change.

## Quick start

```sh
git clone https://github.com/al1yass2n/scholarnet && cd scholarnet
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

**Methods.** `element.setLayout("network" | "timeline")`, `element.toSVG()` returns the visible graph as an SVG string, and `await element.toPNG(scale)` returns a PNG `Blob`.

**Events.** `list-toggle` (detail `{ open }`), `layout-change`, `node-select` fires with `event.detail.node` (or `null`), and `graph-load` fires when data is ready. Call `element.select("author:doe-jane")` to select a node from your own code.

### Hugo, Jekyll, WordPress and others

Step-by-step guides with ready-made files for Hugo (Wowchemy, Hugo Blox), Jekyll (al-folio) and WordPress are in [docs/embedding.md](docs/embedding.md).

## Recommended BibTeX format

bib2graph reads almost any .bib file, but the graph is only as complete as the data. Each entry should have:

| Field | Why | Example |
|---|---|---|
| `author` | Full names, separated by `and`. Full given names let the same person be recognised across papers. | `author = {Yassin, Ali and Seba, Hamida}` |
| `title` | Shown on the node and in the card. | `title = {Backbone Extraction in Weighted Networks}` |
| `year` | Used by the year slider and shown in the card. | `year = {2024}` |
| `journal` or `booktitle` | The venue: `journal` for `@article`, `booktitle` for `@inproceedings`. Add the acronym in parentheses once and it's learned for every entry. | `booktitle = {International Conference on Complex Networks (COMPLEX NETWORKS)}` |
| `doi` or `url` | The "Read paper" link. Write only the DOI itself. | `doi = {10.1038/s41598-023-12345-6}` |
| `featured` (optional) | Puts the paper on the homepage graph. | `featured = {true}` |

Talks, posters and abstracts go in `@misc` with the event in `howpublished`. A link is optional for those.

```bibtex
@inproceedings{yassin2024backbone,
  author    = {Yassin, Ali and Cherifi, Hocine and Seba, Hamida},
  title     = {Backbone Extraction in Weighted Networks},
  booktitle = {International Conference on Complex Networks (COMPLEX NETWORKS)},
  year      = {2024},
  doi       = {10.1007/978-3-031-00000-0_1},
  featured  = {true}
}
```

### Checking your file

`bib2graph check` works like a spell-checker. It lists every entry that breaks these rules, with the line number and a concrete fix:

```
$ bib2graph check refs.bib
refs.bib:42  error    smith2021: has no year
    fix: add  year = {2024}
refs.bib:57  warning  doe2022: is an @inproceedings without a booktitle
    fix: add  booktitle = {Full Conference Name (ACRONYM)}
refs.bib:63  tip      lee2020: initials only: "Lee, J."
    fix: write full given names (Doe, Jane) so the same person is recognised across papers

1 error, 1 warning, 1 tip in 35 entries.
```

**Missing data is your call.** bib2graph never fills a gap itself. You either supply the value or continue without it:

- **Supply it:** `bib2graph check refs.bib --fix` asks for each missing year, venue and DOI. Press Enter to skip one, or `q` to stop. Your answers are added to the entry and nothing else in the file changes. The previous version is saved as `refs.bib.bak`. A normal build asks the same question when it runs in a terminal (`--no-input` turns this off).
- **Continue:** the graph is built with the gaps, which are listed in `review.md`. The paper still appears, without the missing year, venue or link.
- **In CI:** `--strict` makes the build fail while anything is missing or a name needs a decision.

## Messy BibTeX is expected

Bibliographies exported from Zotero, Mendeley, Google Scholar, JabRef or written by hand are inconsistent. bib2graph normalizes them before building anything, and lists every change in `review.md`:

| Problem | What happens |
|---|---|
| BibLaTeX fields (`journaltitle`, `date`, `eventtitle`) and types (`@online`, `@report`, `@thesis`, `@presentation`...) | Mapped to their BibTeX equivalents |
| LaTeX accents in any form (`M{\"u}ller`, `M\"uller`, `M\"{u}ller`) | Decoded to Unicode, so they're the same person |
| Organizations as authors (`{World Health Organization}`) | Kept as one name, never split or compared as a person |
| `and others` / `et al.` | Shown as "and others"; no fictional person is added |
| No venue field | Taken from `note` or `howpublished` only when it clearly names an event |
| arXiv-only entries | Found in `journal`, `eprint`, `note` or `url`; shown as preprints with an arXiv link, not as a journal |
| Same DOI twice | One paper kept, the duplicate reported |
| Same citation key twice | Both kept, the second renamed and reported |
| Whole volumes (`@proceedings`, `@collection`) | Skipped and reported (they aren't papers you wrote) |
| Unknown entry types, missing title or year | Kept with what information there is, and reported |
| Broken syntax | That entry is skipped with its line number; the rest of the file still builds |

`examples/messy.bib` shows all of these at once.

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
    orcid: 0000-0002-1825-0097             # checksum-verified
    scholar: abcdEFGHijkl                  # Google Scholar user id or profile URL
    dblp: 123/4567                         # DBLP pid or profile URL
  - name: "Smith, John"
    distinct: ["Smith, J."]                # different people: stop flagging

venues:
  - name: NeurIPS
    type: conference
    fullName: Conference on Neural Information Processing Systems
    aliases: ["Advances in Neural Information Processing Systems"]
    url: https://neurips.cc
```

Profile links are only ever taken from this file. An ID that doesn't validate (for example an ORCID with a wrong check digit) is reported in `review.md` and not shown.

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

## Lab and group graphs

Give several `.bib` files to build one network for a lab or group. Mark members with `--member` (repeatable) or `members:` in the aliases file; they get a ring and their names are always labelled.

```
bib2graph alice.bib bob.bib carol.bib --title "Our Lab" \
  --member "Smith, Alice" --member "Jones, Bob" --member "Lee, Carol" -o lab-out
```

The same paper often appears in several members' files. Entries in different files with the same DOI, or the same title and year, are kept once (preferring the one with a DOI or URL), and each merge is listed in `review.md`. The online maker accepts several files too. `examples/lab/` has a fictional example.

## CLI reference

```
bib2graph check <file.bib> [--fix] [--strict]
  Lists entries that break the recommended format, with a fix for each.
  Exits 1 on errors (with --strict, on warnings too). --fix asks for missing values.

bib2graph <file.bib> [more.bib ...] [options]

  -o, --out <dir>         output directory (default ./bib2graph-out)
  -a, --aliases <file>    aliases YAML (default: aliases.yaml next to the .bib)
      --self <name>       your name as it appears in the .bib, e.g. "Doe, Jane"
      --title <text>      title shown on the graph
      --member <name>     lab graphs: highlight a member (repeatable)
      --home <mode>       auto | featured | recent
      --since <year>      homepage: only papers from this year on
      --max <n>           homepage: at most n papers
      --theme <t>         home.svg theme: light | dark
      --palette <name>    default | sunset | forest | mono
      --no-bibtex         don't include each entry's BibTeX (hides "Copy BibTeX")
      --no-misc-venues    don't link talks and posters (@misc) to the event in howpublished
      --no-input          never ask questions, even in a terminal
      --strict            exit with code 2 if data is missing or a name needs a decision (useful in CI)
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

Positions (`x`, `y`) are precomputed with a seeded layout, so the picture is the same on every visit and loads instantly. `tx`, `ty` hold the optional timeline layout, and `meta.axis` its year columns when older years are grouped into bands.

`examples/synthetic-large.bib` is synthetic test data (a 25-year career with about 250 invented papers) for checking how larger records look. Regenerate it with `node scripts/make-synthetic.mjs`.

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
