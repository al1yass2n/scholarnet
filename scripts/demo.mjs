// Builds the demo site in demo/: the sample homepage, the synthetic stress
// test, the lab example and the drag-and-drop maker.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";

const cli = (...args) => execFileSync("node", ["dist/cli.js", ...args, "--no-input"], { stdio: "inherit" });
cli("examples/sample.bib", "-a", "examples/aliases.yaml", "-o", "demo/out");
cli("examples/synthetic-large.bib", "--self", "Rivera, Sam", "--title", "Sam Rivera (synthetic test data)", "-o", "demo/large");
cli("examples/lab/chidi.bib", "examples/lab/jane.bib", "examples/lab/yui.bib", "--title", "Example Lab (fictional)",
  "--member", "Doe, Jane", "--member", "Okafor, Chidi", "--member", "Tanaka, Yui", "-o", "demo/lab");
mkdirSync("demo/make", { recursive: true });
copyFileSync("dist/maker.js", "demo/make/maker.js");
copyFileSync("dist/research-graph.js", "demo/make/research-graph.js");
copyFileSync("examples/sample.bib", "demo/make/sample.bib");
