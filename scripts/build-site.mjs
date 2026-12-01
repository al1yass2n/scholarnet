// Builds the project website in site/: example data for every live graph,
// the web component, the in-browser maker and a share-card picture.
// Run with `npm run site`, then serve site/ (for example `npx serve site`).
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { renderShareCard } from "../dist/index.js";
import { writeExamplePages } from "./examples-pages.mjs";

const cli = (out, ...args) => execFileSync("node", ["dist/cli.js", ...args, "-o", `site/data/${out}`, "--no-input"], { stdio: ["ignore", "ignore", "inherit"] });

cli("sample", "examples/sample.bib", "-a", "examples/aliases.yaml");
cli("lab", "examples/lab/chidi.bib", "examples/lab/jane.bib", "examples/lab/yui.bib", "--title", "Example Lab (fictional)",
  "--member", "Doe, Jane", "--member", "Okafor, Chidi", "--member", "Tanaka, Yui");
cli("topics", "examples/sample.bib", "-a", "examples/aliases.yaml", "--topics", "keywords");
cli("large", "examples/synthetic-large.bib", "--self", "Rivera, Sam", "--title", "Sam Rivera (synthetic test data)", "--topics", "keywords");
cli("messy", "examples/messy.bib", "--title", "A messy .bib file");

mkdirSync("site/assets", { recursive: true });
copyFileSync("dist/research-graph.js", "site/assets/research-graph.js");
copyFileSync("dist/maker.js", "site/assets/maker.js");
copyFileSync("examples/sample.bib", "site/assets/sample.bib");

// The share card for the sample, shown on the homepage.
const sample = JSON.parse(readFileSync("site/data/sample/graph.json", "utf8"));
writeFileSync("site/data/sample/share.svg", renderShareCard(sample));
writeExamplePages();
console.log("Built site/ — serve it with: npx serve site");
