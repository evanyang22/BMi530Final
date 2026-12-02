import { summarizeComparison, distanceLabel } from "/interpretation.js";
import { readComparisonTarget } from "/dashboard.js";

const element = (id) => document.getElementById(id);
const section = element("compare-regions");
const single = element("work-area");
const links = document.querySelectorAll(".workspace-nav a");
const run = element("run-comparison");
const checkMethod = element("run-method-check");
const output = element("compare-results");
const rows = element("compare-rows");
const locus = element("locus-map");
const track = element("compare-track");
const zoom = element("compare-zoom");
const detail = element("compare-detail");
const plot = element("compare-detail-plot");
const progress = element("compare-progress");
const errorBox = element("compare-error");
const number = new Intl.NumberFormat("en-US");
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });

let apiKey = "";
let runId;
let selectedRegion;
let summaryVersion = 0;
let methodDone = false;
let setupVersion = 0;
let setupKey;
let setup;
let running = false;

function showWorkspace() {
  const comparing = location.hash === "#compare-regions";
  single.hidden = comparing;
  section.hidden = !comparing;
  links[Number(comparing)].setAttribute("aria-current", "page");
  links[Number(!comparing)].removeAttribute("aria-current");
  if (comparing) syncSetup();
}
window.addEventListener("hashchange", showWorkspace);
showWorkspace();
document.addEventListener("labtargetchange", () => {
  if (!section.hidden) syncSetup();
});
element("edit-compare-setup").addEventListener("click", () => {
  element("advanced-settings").open = true;
});

// Read the live key before the single-region form clears the input.
element("key-form").addEventListener("submit", () => {
  apiKey = element("api-key").value.trim() || apiKey;
}, { capture: true });

async function request(path, options) {
  const response = await fetch(path, options);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error);
  return payload;
}

function showError(error) {
  errorBox.textContent = error.message.includes("API key") ?
    "Add your AlphaGenome API key in Single region or in the project's .env file, then retry." :
    error.message;
  errorBox.hidden = false;
}

function showRegion(region) {
  selectedRegion = region.index;
  for (const button of section.querySelectorAll("[data-region]")) {
    button.setAttribute("aria-pressed", String(Number(button.dataset.region) === selectedRegion));
  }
  element("compare-detail-title").textContent = `RNA-seq · ${distanceLabel(region)}`;
  element("compare-coordinates").textContent = region.coordinates;
  element("locus-selection").textContent = `${distanceLabel(region)} · ${region.coordinates}`;
  if (!runId) return;
  const masked = region.fraction === null ? "Masking percentage unavailable" : `Masking ${percent.format(region.fraction)}`;
  const shuffled = region.shuffle?.map((fraction) => percent.format(fraction)).join(" · ");
  element("compare-region-prediction").textContent = shuffled ? `${masked} / GC shuffle ${shuffled}` : masked;
  detail.hidden = false;
  showPlot();
}

function updateActions() {
  run.disabled = running || !setup;
  checkMethod.disabled = running || !runId || methodDone;
}

async function syncSetup() {
  const { gene, cell, window, cellName, waiting } = readComparisonTarget();
  const selection = { gene, cell, window };
  const key = JSON.stringify([selection, waiting, cellName]);
  if (key === setupKey) return;
  setupKey = key;
  const version = ++setupVersion;
  summaryVersion++;
  setup = undefined;
  runId = undefined;
  selectedRegion = undefined;
  methodDone = false;
  updateActions();
  for (const id of ["compare-results", "compare-detail", "locus-panel", "method-action", "compare-track-field", "compare-error"]) {
    element(id).hidden = true;
  }
  element("compare-gene").textContent = gene || "—";
  element("compare-gene-location").textContent = "";
  element("compare-cell").textContent = cellName || "—";
  element("compare-window").textContent = window;
  element("compare-window-note").textContent = "";
  element("compare-signal-caption").textContent = "Exon signal relative to the same unedited sequence.";
  const empty = element("compare-empty");
  empty.hidden = false;
  empty.textContent = waiting ? "Loading the setup from Single region…" : "Choose a gene and cell type in Single region.";
  if (!gene || !cell) return;
  empty.textContent = "Preparing the eight regions…";
  try {
    const metadata = await request("/api/comparisons/design", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(selection),
    });
    if (version !== setupVersion) return;
    setup = selection;
    const strand = metadata.gene.strand === "+" ? "forward" : "reverse";
    element("compare-gene").textContent = metadata.gene.gene_name;
    element("compare-gene-location").textContent = `${metadata.gene.chrom} · ${strand} strand`;
    element("compare-window").textContent = metadata.windowLabel;
    const expanded = metadata.requestedWindow !== metadata.windowLabel ?
      `Expanded from ${metadata.requestedWindow} to fit all eight regions. ` : "";
    const coverage = metadata.geneFraction === 1 ? "Includes the full gene." :
      `Includes ${percent.format(metadata.geneFraction)} of the gene. Only exons inside the window are scored.`;
    element("compare-window-note").textContent = expanded + coverage;
    element("compare-signal-caption").textContent =
      `Signal summed across ${metadata.gene.gene_name} exons in the window, relative to the same unedited sequence.`;
    drawLocus(metadata);
    showRegion(metadata.regions[0]);
    empty.textContent = "Run the comparison to see all eight regions side by side.";
    updateActions();
  } catch (error) {
    if (version !== setupVersion) return;
    setupKey = undefined;
    empty.textContent = "The comparison setup is unavailable.";
    showError(error);
  }
}

function drawLocus({ gene, regions, exons }) {
  element("compare-locus-caption").textContent = `Select a 500 bp interval on ${gene.chrom}.`;
  locus.setAttribute("aria-label", `${gene.gene_name} locus and tested regions`);
  const start = Math.min(gene.start, ...regions.map((region) => region.interval.start));
  const end = Math.max(gene.end, ...regions.map((region) => region.interval.end));
  const position = (value) => `${100 * (value - start) / (end - start)}%`;
  locus.replaceChildren();
  const axis = document.createElement("div");
  axis.className = "locus-axis";
  const body = document.createElement("div");
  body.className = "locus-gene";
  body.style.left = position(gene.start);
  body.style.right = `calc(100% - ${position(gene.end)})`;
  body.textContent = gene.gene_name;
  for (const [lo, hi] of exons || []) {
    const exon = document.createElement("i");
    exon.className = "locus-exon";
    exon.style.left = `${100 * (lo - gene.start) / (gene.end - gene.start)}%`;
    exon.style.width = `${100 * (hi - lo) / (gene.end - gene.start)}%`;
    exon.setAttribute("aria-hidden", "true");
    body.append(exon);
  }
  const tss = document.createElement("span");
  tss.className = "locus-tss";
  tss.style.left = position(gene.tss);
  tss.textContent = "Transcription start";
  axis.append(body, tss);
  for (const region of regions) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "locus-region";
    button.dataset.region = region.index;
    button.dataset.group = region.group;
    button.style.left = position(region.interval.start);
    button.style.right = `calc(100% - ${position(region.interval.end)})`;
    button.setAttribute("aria-label", distanceLabel(region));
    button.title = distanceLabel(region);
    button.addEventListener("click", () => showRegion(region));
    axis.append(button);
  }
  const coordinates = document.createElement("div");
  coordinates.className = "locus-coordinates";
  for (const coordinate of [start + 1, end]) {
    const label = document.createElement("span");
    label.textContent = number.format(coordinate);
    coordinates.append(label);
  }
  locus.append(axis, coordinates);
  element("locus-panel").hidden = false;
}

function showPlot() {
  plot.hidden = true;
  element("compare-detail-status").textContent = "Loading region tracks…";
  const params = new URLSearchParams({ track: track.value, zoom: zoom.value, region: selectedRegion,
                                     design: document.documentElement.dataset.labTheme });
  plot.src = `/api/comparisons/${runId}/export/tracks.png?${params}`;
}

plot.addEventListener("load", () => {
  plot.hidden = false;
  element("compare-detail-status").textContent = "";
});
plot.addEventListener("error", () => {
  element("compare-detail-status").textContent = "Could not load these tracks. Select the region again to retry.";
});

function regionRow(region, scale) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "comparison-row";
  button.dataset.region = region.index;
  button.dataset.group = region.group;
  const distance = document.createElement("span");
  distance.textContent = distanceLabel(region).replace(" upstream", "");
  const bar = document.createElement("span");
  bar.className = "comparison-bar";
  bar.setAttribute("aria-hidden", "true");
  if (region.fraction !== null) {
    const fill = document.createElement("span");
    fill.className = "comparison-fill";
    fill.style.width = `${100 * region.fraction / scale}%`;
    bar.append(fill);
  }
  region.shuffle?.forEach((fraction, index) => {
    const dot = document.createElement("span");
    dot.className = "shuffle-dot";
    dot.style.left = `${100 * fraction / scale}%`;
    dot.style.top = `${7 + index * 7}px`;
    bar.append(dot);
  });
  const value = document.createElement("strong");
  value.textContent = region.fraction === null ? "N/A" : percent.format(region.fraction);
  button.append(distance, bar, value);
  const shuffles = region.shuffle?.map((fraction) => percent.format(fraction)).join(", ");
  const rowLabel = `${distanceLabel(region)}, ${region.coordinates}, masking ${value.textContent} remaining${shuffles ? `, shuffle ${shuffles}` : ""}`;
  button.setAttribute("aria-label", rowLabel);
  button.title = rowLabel;
  button.addEventListener("click", () => showRegion(region));
  return button;
}

async function loadSummary(id, trackIndex = "", regionIndex = 0) {
  const version = ++summaryVersion;
  const params = new URLSearchParams();
  if (trackIndex !== "") params.set("track", trackIndex);
  const result = await request(`/api/comparisons/${id}/summary?${params}`);
  if (version !== summaryVersion) return;
  runId = id;
  methodDone = result.methodCheck?.phase === "done";
  checkMethod.disabled = methodDone || run.disabled;
  checkMethod.textContent = methodDone ? "Method check complete" : "Run method check";
  element("method-action").hidden = false;
  element("method-legend").hidden = !methodDone;
  output.classList.toggle("has-method-check", methodDone);
  track.replaceChildren(...result.tracks.map(([index, label]) => new Option(label, index)));
  track.value = result.track;
  element("compare-track-field").hidden = false;
  const values = result.regions.flatMap((region) => [region.fraction ?? 0, ...(region.shuffle ?? [])]);
  const scale = Math.max(1.15, ...values) * 1.03;
  output.style.setProperty("--baseline", `${100 / scale}%`);
  rows.replaceChildren();
  for (const [group, label] of [["near", "Near the transcription start"], ["far", "Farther upstream · comparison regions"]]) {
    const heading = document.createElement("h3");
    heading.textContent = label;
    rows.append(heading, ...result.regions.filter((region) => region.group === group).map((region) => regionRow(region, scale)));
  }
  const copy = summarizeComparison(result);
  element("compare-observation-context").textContent = copy.context;
  element("compare-finding").textContent = copy.observation;
  element("compare-takeaway").textContent = copy.takeaway;
  const locationInsight = element("compare-location-insight");
  locationInsight.textContent = copy.location;
  locationInsight.hidden = !copy.location;
  drawLocus(result);
  element("compare-empty").hidden = true;
  output.hidden = false;
  showRegion(result.regions[regionIndex]);
}

track.addEventListener("change", async () => {
  errorBox.hidden = true;
  try {
    await loadSummary(runId, track.value, selectedRegion);
  } catch (error) {
    showError(error);
  }
});
zoom.addEventListener("change", showPlot);

async function runBatch(methodCheck) {
  if (!setup || running || (methodCheck && !runId)) return;
  const version = setupVersion;
  running = true;
  updateActions();
  track.disabled = true;
  rows.inert = true;
  locus.inert = true;
  errorBox.hidden = true;
  progress.hidden = false;
  element("compare-progress-bar").value = 0;
  element("compare-progress-text").textContent = methodCheck ? "Starting method check…" : "Starting comparison…";
  try {
    const headers = { "Content-Type": "application/json" };
    if (apiKey) headers.Authorization = "Bearer " + apiKey;
    const route = methodCheck ? `/api/comparisons/${runId}/method-check` : "/api/comparisons";
    const reply = await request(route, { method: "POST", headers, body: JSON.stringify(methodCheck ? {} : setup) });
    const id = methodCheck ? runId : reply.id;
    while (true) {
      const status = await request(methodCheck ? route : `/api/comparisons/${id}`);
      element("compare-progress-bar").value = status.progress;
      element("compare-progress-text").textContent = status.message;
      if (status.phase === "error") throw new Error(status.message);
      if (status.phase === "done") break;
      await new Promise((resolve) => setTimeout(resolve, 375));
    }
    if (version === setupVersion) await loadSummary(id, methodCheck ? track.value : "", selectedRegion ?? 0);
  } catch (error) {
    if (version === setupVersion) showError(error);
  } finally {
    progress.hidden = true;
    running = false;
    updateActions();
    track.disabled = false;
    rows.inert = false;
    locus.inert = false;
  }
}
run.addEventListener("click", () => runBatch(false));
checkMethod.addEventListener("click", () => runBatch(true));
