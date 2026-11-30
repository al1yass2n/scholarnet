// Build script: bundles the CLI (Node) and the web component (browser).
import { build } from "esbuild";

await Promise.all([
  build({
    entryPoints: ["src/cli.ts"], outfile: "dist/cli.js", bundle: true, platform: "node",
    format: "esm", target: "node18", packages: "external", banner: { js: "" },
  }),
  build({
    entryPoints: ["src/index.ts"], outfile: "dist/index.js", bundle: true, platform: "node",
    format: "esm", target: "node18", packages: "external",
  }),
  build({
    entryPoints: ["src/web/research-graph.ts"], outfile: "dist/research-graph.js", bundle: true,
    platform: "browser", format: "esm", target: "es2022", minify: true, legalComments: "none",
  }),
  build({
    entryPoints: ["src/web/maker.ts"], outfile: "dist/maker.js", bundle: true,
    platform: "browser", format: "esm", target: "es2022", minify: true, legalComments: "none",
  }),
]);
console.log("built dist/");
