/**
 * The in-browser maker behind site/make.html: drop .bib files, get a graph,
 * downloads and an embed snippet. Everything runs locally; nothing is uploaded.
 */
import "./research-graph.js";
import type { ResearchGraph } from "./research-graph.js";
import { buildFromBibtex, type BibSource, type PipelineResult } from "../core/pipeline.js";
import { renderStandaloneHtml } from "../core/html.js";
import { renderSvg } from "../core/svg.js";

const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector(sel) as T;

let sources: BibSource[] = [];
let built: PipelineResult | undefined;
let componentJs: string | undefined;

const fileInput = $<HTMLInputElement>("#files");
const drop = $("#drop");
const titleInput = $<HTMLInputElement>("#title");
const selfSelect = $<HTMLSelectElement>("#self");
const membersBox = $("#members");
const paletteSelect = $<HTMLSelectElement>("#palette");
const topicsSelect = $<HTMLSelectElement>("#topics");
const graphEl = $<ResearchGraph>("#preview");
const status = $("#status");

async function readFiles(list: FileList | File[]) {
  const files = [...list].filter((f) => /\.(bib|bibtex|txt)$/i.test(f.name) || f.type.startsWith("text/"));
  if (!files.length) { say("Those don't look like .bib files.", true); return; }
  sources = await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() })));
  fillPeople();
  rebuild();
}

function say(text: string, error = false) {
  status.textContent = text;
  status.classList.toggle("error", error);
}

/** Offer the people in the files, most papers first, for "this is me" and lab members. */
function fillPeople() {
  const first = buildFromBibtex(sources, {});
  const people = first.full.nodes.filter((n) => n.type === "author" && !n.attrs.organization)
    .sort((a, b) => (b.attrs.paperCount as number) - (a.attrs.paperCount as number) || a.label.localeCompare(b.label));
  const many = sources.length > 1;
  selfSelect.innerHTML = `<option value="">Nobody</option>` + people.map((p) =>
    `<option value="${esc(String(p.attrs.sortName ?? p.label))}">${esc(p.label)} (${p.attrs.paperCount})</option>`).join("");
  // Guess nothing: in a single file the most frequent author is offered first, not chosen.
  $("#self-row").hidden = false;
  membersBox.innerHTML = people.slice(0, 24).map((p) =>
    `<label><input type="checkbox" value="${esc(String(p.attrs.sortName ?? p.label))}"> ${esc(p.label)} <span>${p.attrs.paperCount}</span></label>`).join("");
  $("#members-row").hidden = !many;
  if (!titleInput.value) titleInput.placeholder = many ? "Our lab — Research network" : "Research network";
}

function rebuild() {
  if (!sources.length) return;
  const members = [...membersBox.querySelectorAll<HTMLInputElement>("input:checked")].map((i) => i.value);
  built = buildFromBibtex(sources, {
    config: {
      ...(selfSelect.value ? { self: selfSelect.value } : {}),
      ...(members.length ? { members } : {}),
      ...(titleInput.value.trim() ? { title: titleInput.value.trim() } : {}),
    },
    topics: { source: topicsSelect.value as "off" | "keywords" | "titles" },
  });
  const g = built.full;
  const count = (t: string) => g.nodes.filter((n) => n.type === t).length;
  if (!count("paper")) { say("No papers found in that file. Is it BibTeX?", true); return; }
  const palette = paletteSelect.value;
  if (palette === "default") graphEl.removeAttribute("palette"); else graphEl.setAttribute("palette", palette);
  graphEl.data = g;
  const review = built.result.review.filter((r) => r.kind.startsWith("author-") || r.kind.startsWith("venue-")).length;
  const withKeywords = g.nodes.filter((n) => n.type === "paper" && Array.isArray(n.attrs.keywords)).length;
  const topicNote = count("topic") ? `, ${count("topic")} topics` : "";
  const topicHint = topicsSelect.value === "off" || count("topic") ? ""
    : topicsSelect.value === "keywords" && !withKeywords ? " No entry has a keywords field, so there are no topics; try recurring title words."
    : " No topic is shared by two or more papers.";
  say(`${count("paper")} papers, ${count("author")} people, ${count("conference") + count("journal")} venues${topicNote} from ${sources.map((s) => s.name).join(", ")}.` +
    (review ? ` ${review} possible duplicate name${review === 1 ? "" : "s"} were left unmerged; see the review report.` : "") +
    (built.parse.errors.length ? ` ${built.parse.errors.length} entr${built.parse.errors.length === 1 ? "y" : "ies"} could not be read.` : "") + topicHint);
  document.body.classList.add("ready");
  $("#snippet").textContent = snippet();
}

function snippet(): string {
  const p = paletteSelect.value;
  return `<script type="module" src="/research-graph.js"></script>\n<research-graph src="/graph.json"${p !== "default" ? ` palette="${p}"` : ""}></research-graph>`;
}

function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function component(): Promise<string> {
  componentJs ??= await (await fetch(new URL("research-graph.js", import.meta.url))).text();
  return componentJs;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// ---- wiring ----
fileInput.addEventListener("change", () => fileInput.files && readFiles(fileInput.files));
for (const ev of ["dragenter", "dragover"]) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); });
for (const ev of ["dragleave", "drop"]) drop.addEventListener(ev, () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => { e.preventDefault(); const f = (e as DragEvent).dataTransfer?.files; if (f?.length) readFiles(f); });
$("#sample").addEventListener("click", async () => {
  const text = await (await fetch(new URL("sample.bib", import.meta.url))).text();
  sources = [{ name: "sample.bib", text }];
  fillPeople();
  selfSelect.value = "Doe, Jane";
  rebuild();
});
for (const el of [titleInput, selfSelect, paletteSelect, topicsSelect]) el.addEventListener("change", rebuild);
titleInput.addEventListener("input", () => { clearTimeout((titleInput as any)._t); (titleInput as any)._t = setTimeout(rebuild, 400); });
membersBox.addEventListener("change", rebuild);

$("#dl-json").addEventListener("click", () => built && download("graph.json", JSON.stringify(built.full), "application/json"));
$("#dl-js").addEventListener("click", async () => download("research-graph.js", await component(), "text/javascript"));
$("#dl-html").addEventListener("click", async () => built &&
  download("research-network.html", renderStandaloneHtml(built.full, await component(), { palette: paletteSelect.value }), "text/html"));
$("#dl-review").addEventListener("click", () => built && download("review.md", built.review, "text/markdown"));
$("#dl-svg").addEventListener("click", () => built && download("research-network.svg", renderSvg(built.home, { palette: paletteSelect.value, title: true }), "image/svg+xml"));
$("#dl-share").addEventListener("click", async () => {
  const blob = await graphEl.toShareImage();
  if (blob) download("research-network-share.png", blob, "image/png");
});
$("#copy").addEventListener("click", async () => {
  const btn = $<HTMLButtonElement>("#copy");
  try { await navigator.clipboard.writeText(snippet()); btn.textContent = "Copied"; }
  catch { btn.textContent = "Select the text and copy it"; }
  setTimeout(() => { btn.textContent = "Copy snippet"; }, 1600);
});
