// Writes site/examples/*.html: one live example per page, with a left nav.
// Called by build-site.mjs. All data is fictional or synthetic.
import { mkdirSync, writeFileSync } from "node:fs";

const GH = "https://github.com/al1yass2n/scholarnet";
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** One entry per page: slug, nav title, heading, one-line lede, things to try, the graph(s), how it's made. */
const PAGES = [
  {
    group: "Basics", slug: "homepage", nav: "Homepage graphic", title: "A graphic for your homepage",
    lede: "A compact view of your closest collaborators and venues, linking to the full network.",
    tries: ["Click a person", "Press “Browse as a list”"],
    body: `<research-graph src="../data/sample/graph.home.json" view="compact" full-view-href="full-view.html"></research-graph>`,
    code: `<research-graph src="graph.home.json" view="compact"\n  full-view-href="/research/"></research-graph>`,
  },
  {
    group: "Basics", slug: "full-view", nav: "Full view", title: "Everything, searchable",
    lede: "Every paper, person and venue, with a details card and a searchable list.",
    tries: ["Click Jane Doe for her stats and ORCID link", "Open a paper and copy its BibTeX", "Search “calibration”"],
    body: `<research-graph src="../data/sample/graph.json"></research-graph>`,
    code: `<research-graph src="graph.json"></research-graph>`,
  },
  {
    group: "Explore", slug: "years", nav: "Years and timeline", title: "Watch the record grow",
    lede: "Filter by year with the slider, or press play. Switch to the timeline to place papers by year.",
    tries: ["Press ▶", "Switch to Timeline, then click a year"],
    controls: `<div class="seg" role="group" aria-label="Layout" data-layout>
  <button type="button" data-v="network" aria-pressed="true">Network</button><button type="button" data-v="timeline" aria-pressed="false">Timeline</button>
</div>`,
    body: `<research-graph id="g" src="../data/sample/graph.json" list="closed"></research-graph>`,
    code: `<research-graph src="graph.json" layout="timeline"></research-graph>`,
  },
  {
    group: "Explore", slug: "topics", nav: "Topics", title: "Topics from your keywords",
    lede: "Optional. Papers that share a keyword are linked to a topic, so research themes show up as clusters.",
    tries: ["Click a purple triangle", "Hide topics with the Topics chip"],
    body: `<research-graph src="../data/topics/graph.json"></research-graph>`,
    code: `scholarnet refs.bib --topics keywords\n# or, without keywords:  --topics titles`,
  },
  {
    group: "Style", slug: "themes", nav: "Themes", title: "Match your site",
    lede: "Four palettes, light and dark. Visitors can switch with the moon button.",
    controls: `<div class="seg" role="group" aria-label="Palette" data-attr="palette">
  <button type="button" data-v="" aria-pressed="true">Default</button><button type="button" data-v="sunset" aria-pressed="false">Sunset</button><button type="button" data-v="forest" aria-pressed="false">Forest</button><button type="button" data-v="mono" aria-pressed="false">Mono</button>
</div>
<div class="seg" role="group" aria-label="Theme" data-attr="theme">
  <button type="button" data-v="light" aria-pressed="true">Light</button><button type="button" data-v="dark" aria-pressed="false">Dark</button>
</div>`,
    body: `<research-graph id="g" src="../data/sample/graph.json" theme="light" list="closed"></research-graph>`,
    code: `<research-graph src="graph.json" palette="forest" theme="dark"></research-graph>`,
  },
  {
    group: "Style", slug: "share", nav: "Share and export", title: "Images to share",
    lede: "A 1200×630 card with your highlights for X and LinkedIn, plus PNG and SVG of what's on screen.",
    tries: ["Use the download button (bottom right of any graph)"],
    body: `<img class="share" src="../data/sample/share.svg" width="1200" height="630" alt="Share card: the sample network with paper counts, top coauthors, top venues and papers per year">`,
    code: `const blob = await document.querySelector("research-graph").toShareImage();`,
  },
  {
    group: "Records", slug: "lab", nav: "Lab or group", title: "A lab from three .bib files",
    lede: "Each member exports their own file. Shared papers appear once; members have a ring.",
    tries: ["Click a ringed member"],
    body: `<research-graph src="../data/lab/graph.json"></research-graph>`,
    code: `scholarnet jane.bib chidi.bib yui.bib \\\n  --member "Doe, Jane" --member "Okafor, Chidi" --member "Tanaka, Yui"`,
  },
  {
    group: "Records", slug: "large", nav: "250 papers", title: "A 25-year career",
    lede: "Synthetic test data: 249 papers, 70 coauthors. Only the busiest names are labelled; the rest are in the list.",
    note: "Synthetic test data",
    tries: ["Drag the year slider back to 2005", "Try the topics chip"],
    body: `<research-graph src="../data/large/graph.json" style="--rg-height:760px"></research-graph>`,
    code: `scholarnet career.bib --self "Rivera, Sam" --topics keywords`,
  },
  {
    group: "Records", slug: "messy", nav: "Messy BibTeX", title: "A file full of problems",
    lede: "Duplicates, missing fields and broken braces. It still builds, and tells you what to fix.",
    tries: ["Open review.md"],
    body: `<research-graph src="../data/messy/graph.json" style="--rg-height:520px" list="closed"></research-graph>`,
    after: `<pre class="term"><span class="c">$ scholarnet check messy.bib</span>
messy.bib:12  <span class="w">warning</span>  corp2020dup has the same DOI as corp2020
messy.bib:62  <span class="e">error</span>    notitle: has no title
messy.bib:81  <span class="e">error</span>    could not be read: unterminated braced value

2 errors, 8 warnings, 5 tips in 11 entries.
<span class="ok">7 missing values can be typed in with --fix</span></pre>
<p class="more"><a href="../data/messy/review.md">review.md</a> lists every gap and every name that needs a decision.</p>`,
    code: `scholarnet check refs.bib --fix`,
  },
];

const ICON = `<svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true"><path d="M9 22L16 9l7 13z" stroke="currentColor" stroke-opacity=".4" stroke-width="2" fill="none"/><circle cx="16" cy="9" r="5" fill="#257de0"/><circle cx="9" cy="22" r="5" fill="#f47230"/><circle cx="23" cy="22" r="5" fill="#00b894"/></svg>`;

function sidebar(current) {
  let html = "", group = "";
  for (const p of PAGES) {
    if (p.group !== group) { html += `${group ? "</ul>" : ""}<p class="side-group">${p.group}</p><ul>`; group = p.group; }
    html += `<li><a href="${p.slug}.html"${p.slug === current ? ' aria-current="page"' : ""}>${p.nav}</a></li>`;
  }
  return `<nav class="ex-side" aria-label="Examples">${html}</ul></nav>`;
}

const SCRIPT = `<script>
const g = document.getElementById("g");
for (const group of document.querySelectorAll(".seg[data-attr]")) group.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  for (const x of group.querySelectorAll("button")) x.setAttribute("aria-pressed", String(x === b));
  if (b.dataset.v) g.setAttribute(group.dataset.attr, b.dataset.v); else g.removeAttribute(group.dataset.attr);
});
for (const group of document.querySelectorAll(".seg[data-layout]")) group.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  for (const x of group.querySelectorAll("button")) x.setAttribute("aria-pressed", String(x === b));
  g.setLayout(b.dataset.v);
});
</script>`;

function page(p, i) {
  const prev = PAGES[i - 1], next = PAGES[i + 1];
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(p.nav)} · scholarnet examples</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cpath d='M9 22L16 9l7 13z' stroke='%23999' stroke-width='2' fill='none'/%3E%3Ccircle cx='16' cy='9' r='5' fill='%23257de0'/%3E%3Ccircle cx='9' cy='22' r='5' fill='%23f47230'/%3E%3Ccircle cx='23' cy='22' r='5' fill='%2300b894'/%3E%3C/svg%3E">
<link rel="stylesheet" href="../assets/site.css">
<script type="module" src="../assets/research-graph.js"></script>
</head>
<body>
<header class="nav">
  <div class="wrap">
    <a class="brand" href="../">${ICON}scholarnet</a>
    <nav aria-label="Main">
      <a href="homepage.html" aria-current="page">Examples</a>
      <a href="../make.html">Make yours</a>
      <a href="${GH}#readme" class="hide-sm">Docs</a>
      <a href="${GH}">GitHub</a>
    </nav>
  </div>
</header>
<div class="wrap ex-layout">
${sidebar(p.slug)}
<main class="ex-main">
  <h1>${esc(p.title)}</h1>
  <p class="lede">${esc(p.lede)}</p>
  ${p.note ? `<p class="note">${esc(p.note)}</p>` : ""}
  ${p.tries?.length ? `<ul class="tries">${p.tries.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}
  ${p.controls ? `<div class="controls">${p.controls}</div>` : ""}
  ${p.body}
  ${p.after ?? ""}
  <pre class="how"><code>${esc(p.code)}</code></pre>
  <nav class="pager" aria-label="More examples">${prev ? `<a href="${prev.slug}.html">← ${prev.nav}</a>` : "<span></span>"}${next ? `<a href="${next.slug}.html">${next.nav} →</a>` : `<a href="../make.html">Make yours →</a>`}</nav>
</main>
</div>
${p.controls ? SCRIPT : ""}
</body>
</html>
`;
}

export function writeExamplePages(dir = "site/examples") {
  mkdirSync(dir, { recursive: true });
  PAGES.forEach((p, i) => writeFileSync(`${dir}/${p.slug}.html`, page(p, i)));
  return PAGES.map((p) => p.slug);
}
