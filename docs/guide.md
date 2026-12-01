# scholarnet guide

How to prepare your BibTeX, fix what is missing, decide on names, and choose what goes on your homepage. For every option and attribute, see the [reference](reference.md). For adding the graph to Hugo, Jekyll or WordPress, see [embedding](embedding.md).

All names and papers in these examples are fictional.

## 1. Recommended BibTeX format

scholarnet reads almost any .bib file, but the graph is only as complete as the data. Each entry should have:

| Field | Why | Example |
|---|---|---|
| `author` | Full names, separated by `and`. Full given names let the same person be recognised across papers. | `author = {Doe, Jane and Okafor, Chidi}` |
| `title` | Shown on the node and in the card. | `title = {Graph Priors for Sequence Labelling}` |
| `year` | Used by the year slider and shown in the card. | `year = {2024}` |
| `journal` or `booktitle` | The venue: `journal` for `@article`, `booktitle` for `@inproceedings`. Add the acronym in parentheses once and it's learned for every entry. | `booktitle = {Annual Meeting of the Association for Computational Linguistics (ACL)}` |
| `doi` or `url` | The "Read paper" link. Write only the DOI itself. | `doi = {10.1234/example.2024.001}` |
| `featured` (optional) | Puts the paper on the homepage graph. | `featured = {true}` |

Talks, posters and abstracts go in `@misc` with the event in `howpublished`. A link is optional for those.

```bibtex
@inproceedings{doe2024graphpriors,
  author    = {Doe, Jane and Okafor, Chidi and Tanaka, Yui},
  title     = {Graph Priors for Sequence Labelling},
  booktitle = {Annual Meeting of the Association for Computational Linguistics (ACL)},
  year      = {2024},
  doi       = {10.1234/example.2024.001},
  featured  = {true}
}
```

### Checking your file

`scholarnet check` works like a spell-checker. It lists every entry that breaks these rules, with the line number and a concrete fix:

```
$ scholarnet check refs.bib
refs.bib:42  error    smith2021: has no year
    fix: add  year = {2024}
refs.bib:57  warning  doe2022: is an @inproceedings without a booktitle
    fix: add  booktitle = {Full Conference Name (ACRONYM)}
refs.bib:63  tip      lee2020: initials only: "Lee, J."
    fix: write full given names (Doe, Jane) so the same person is recognised across papers

1 error, 1 warning, 1 tip in 35 entries.
```

**Missing data is your call.** scholarnet never fills a gap itself. You either supply the value or continue without it:

- **Supply it:** `scholarnet check refs.bib --fix` asks for each missing year, venue and DOI. Press Enter to skip one, or `q` to stop. Your answers are added to the entry and nothing else in the file changes. The previous version is saved as `refs.bib.bak`. A normal build asks the same question when it runs in a terminal (`--no-input` turns this off).
- **Continue:** the graph is built with the gaps, which are listed in `review.md`. The paper still appears, without the missing year, venue or link.
- **In CI:** `--strict` makes the build fail while anything is missing or a name needs a decision.

## 2. Messy BibTeX is expected

Bibliographies exported from Zotero, Mendeley, Google Scholar, JabRef or written by hand are inconsistent. scholarnet normalizes them before building anything, and lists every change in `review.md`:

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

## 3. Names: merging, and the review report

scholarnet merges two spellings only when they are clearly the same:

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

## 4. Homepage curation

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

## 5. Lab and group graphs

Give several `.bib` files to build one network for a lab or group. Mark members with `--member` (repeatable) or `members:` in the aliases file; they get a ring and their names are always labelled.

```
scholarnet jane.bib chidi.bib yui.bib --title "Example Lab" \
  --member "Doe, Jane" --member "Okafor, Chidi" --member "Tanaka, Yui" -o lab-out
```

The same paper often appears in several members' files. Entries in different files with the same DOI, or the same title and year, are kept once (preferring the one with a DOI or URL), and each merge is listed in `review.md`. The online maker accepts several files too. `examples/lab/` has a fictional example.

## 6. Topics (optional)

Add `keywords = {Calibration, Parsing}` to your entries and build with `--topics keywords`. Every keyword shared by two or more papers becomes a topic node linked to those papers, so research themes show up as clusters. Keywords are merged only when they differ in case, spacing or hyphens. "featured" is never a topic. The 12 most used topics are shown, and visitors can hide them with the Topics chip.

Without a keywords field, `--topics titles` uses words that recur in your paper titles instead. Those topics are marked "from titles" in their card, because they are a rough grouping rather than your own labels.

Topics are left out of the homepage graphic, to keep it calm.
