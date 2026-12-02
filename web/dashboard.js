const element = (id) => document.getElementById(id);
const form = element("experiment-form");
const canvas = element("chart");
const context = canvas.getContext("2d");
const liveOnly = document.documentElement.dataset.liveOnly === "true";
const classroom = element("classroom-region");
const interpretation = classroom ? import("/interpretation.js") : null;
const state = {
  mode: liveOnly ? "live" : "demo", key: "", settings: null, cellNames: {}, gene: "TP53",
  design: null, designToken: 0, busy: false, runId: null, result: null, resultToken: 0,
  chart: null, showPreview: false, hover: null,
};

const versions = element("versions");
const versionTab = element("version-tab");
const versionLinks = element("version-links");

function setVersionsOpen(open) {
  versionTab.setAttribute("aria-expanded", String(open));
  versionLinks.inert = !open;
}

versionTab.addEventListener("click", () => setVersionsOpen(versionLinks.inert));
versionLinks.addEventListener("click", (event) => {
  if (!event.target.closest('a[aria-current="page"]')) return;
  event.preventDefault();
  setVersionsOpen(false);
  versionTab.focus();
});
document.addEventListener("pointerdown", (event) => {
  if (!versions.contains(event.target)) setVersionsOpen(false);
});
versions.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !versionLinks.inert) {
    setVersionsOpen(false);
    versionTab.focus();
  }
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) setVersionsOpen(false);
});

const methodHints = {
  n_mask: "Replace bases with N, the symbol for an unknown base.",
  gc_shuffle: "Reorder the bases and keep the exact number of each letter.",
  dinucleotide_shuffle: "Rearrange the sequence while keeping the count of every two-letter pair.",
};
const number = new Intl.NumberFormat("en-US");
const decimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });
const signed = (value, digits = 3) => (value >= 0 ? "+" : "−") + Math.abs(value).toFixed(digits);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(path, data) {
  const headers = {};
  if (state.mode === "live" && state.key && (path.startsWith("/api/cell-types") || path === "/api/runs")) {
    headers.Authorization = "Bearer " + state.key;
  }
  if (data) headers["Content-Type"] = "application/json";
  const response = await fetch(path, data ? { method: "POST", headers, body: JSON.stringify(data) } : { headers });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "The server could not complete the request.");
  return body;
}

function fillSelect(id, choices, selected) {
  const field = element(id);
  field.replaceChildren(...choices.map(([value, label]) => new Option(label, value)));
  if (selected != null && choices.some(([value]) => String(value) === String(selected))) field.value = selected;
}

function formValues() {
  return {
    mode: state.mode, gene: state.gene, cell: element("cell").value, window: element("window").value,
    perturbation: element("perturbation").value, preset: element("preset").value,
    upstream: element("upstream").valueAsNumber, downstream: element("downstream").valueAsNumber,
    coordinates: element("coordinates").value.trim(), replicates: element("replicates").valueAsNumber,
    seed: element("seed").valueAsNumber,
  };
}

export function readComparisonTarget() {
  const { gene, cell, window } = formValues();
  return { gene, cell, window, cellName: state.cellNames[cell] || "",
    waiting: !cell && element("cell").selectedOptions[0]?.textContent === "Loading cell types…" };
}

function applyDefaults() {
  const defaults = state.settings.example;
  state.gene = defaults.gene;
  for (const id of ["gene", "window", "perturbation", "preset", "upstream", "downstream", "replicates", "seed"]) {
    element(id).value = defaults[id];
  }
  element("coordinates").value = "";
  syncFields();
}

function applyClassroom(group) {
  const { offsets, width } = state.settings.classroom;
  applyDefaults();
  element("window").value = "100 KB";
  if (state.cellNames[state.settings.example.cell]) element("cell").value = state.settings.example.cell;
  element("upstream").value = offsets[group] + width - 1;
  element("downstream").value = -offsets[group];
  classroom.value = group;
  element("classroom-context").textContent = "TP53 · K562 · 100 KB · N-masking";
  element("classroom-interval").textContent =
    `${number.format(offsets[group])}–${number.format(offsets[group] + width - 1)} bp upstream · ${number.format(width)} letters masked`;
}

if (classroom) {
  classroom.addEventListener("change", () => {
    applyClassroom(classroom.value);
    queueDesign();
  });
  element("advanced-settings").addEventListener("input", () => {
    classroom.value = "custom";
    element("classroom-context").textContent = "Using advanced settings";
    element("classroom-interval").textContent = "Choose a classroom region to reset the setup.";
  });
}

function syncFields() {
  const preset = element("preset").value;
  const shuffled = element("perturbation").value !== "n_mask";
  element("offset-fields").hidden = preset !== "tss";
  for (const id of ["upstream", "downstream"]) element(id).disabled = preset !== "tss";
  element("shuffle-fields").hidden = !shuffled;
  for (const id of ["replicates", "seed"]) element(id).disabled = !shuffled;
  element("method-hint").textContent = methodHints[element("perturbation").value];
}

function setLocked(locked) {
  state.busy = locked;
  for (const group of form.querySelectorAll("fieldset")) group.disabled = locked;
  if (classroom) classroom.disabled = locked;
  element("load-example").disabled = locked;
  versionTab.disabled = locked;
  if (locked) setVersionsOpen(false);
  for (const button of document.querySelectorAll("[data-mode]")) button.disabled = locked;
  updateRunButton();
}

function updateRunButton() {
  element("run").disabled = state.busy || !state.design || !!state.design.errors.length ||
    !form.checkValidity() || (state.mode === "live" && !state.key && !state.settings?.hasKey);
  element("preview-region").disabled = state.busy || !state.design;
  if (classroom) document.dispatchEvent(new Event("labtargetchange"));
}

function setSource(label, live = false) {
  const source = element("result-source");
  source.textContent = label;
  source.dataset.source = live ? "live" : "demo";
  source.hidden = false;
}

function showChart(status) {
  element("plot-frame").hidden = !state.chart;
  element("plot-frame").dataset.design = String(!!state.chart?.design);
  element("plot-placeholder").hidden = !!state.chart;
  element("plot-placeholder").querySelector("p").textContent = status || "Preparing the chart…";
  element("plot-tooltip").hidden = true;
  state.hover = null;
  drawChart();
}

function showDesign() {
  const design = state.design;
  element("stage-title").textContent = "Experiment preview";
  element("stage-context").textContent = design
    ? [design.gene.gene_name, state.cellNames[element("cell").value], state.settings.perturbations[element("perturbation").value]].filter(Boolean).join(" / ")
    : "Choose a gene, cell type and region.";
  setSource(state.mode === "demo" ? "Synthetic model" : "AlphaGenome API", state.mode === "live");
  element("plot-title").textContent = "Genomic region";
  element("plot-coordinate").textContent = design?.window.label || "";
  element("plot-controls").hidden = true;
  element("plot-legend").hidden = true;
  for (const id of ["metrics", "result-details", "exports", "coverage-note"]) element(id).hidden = true;
  if (classroom) {
    element("single-interpretation").hidden = true;
    element("technical-summary").hidden = true;
  }
  const note = element("chart-status");
  note.hidden = !design;
  if (design) {
    note.textContent = `Perturbed region ${design.region.label} · ${number.format(design.region.length)} bp`;
  }
  state.chart = design ? { ...design, view: design.window, design: true } : null;
  showChart(design ? "" : "Select a valid gene and region to preview the experiment.");
}

function showDesignMessage(message, tone = "error") {
  const node = element("design-message");
  node.textContent = message;
  node.dataset.tone = tone;
}

let designTimer;
function queueDesign({ keepResult = false, delay = 0 } = {}) {
  clearTimeout(designTimer);
  const token = ++state.designToken;
  state.design = null;
  if (!keepResult) {
    state.showPreview = true;
    state.resultToken++;
    showDesign();
  }
  updateRunButton();
  designTimer = setTimeout(() => refreshDesign(token, keepResult), delay);
}

async function refreshDesign(token, keepResult) {
  const data = formValues();
  if (!data.gene) return;
  try {
    const design = await request("/api/design", data);
    if (token !== state.designToken) return;
    state.design = design;
    if (data.preset !== "custom" || !data.coordinates) element("coordinates").value = design.region.label;
    const gene = design.gene;
    element("gene-meta").textContent = `${gene.chrom} · ${gene.strand === "+" ? "forward" : "reverse"} strand · TSS ${number.format(gene.tss + 1)}`;
    const calls = design.calls;
    element("call-count").textContent = `${calls} model calls · 1 reference + ${calls - 1} perturbed`;
    showDesignMessage(design.errors[0] || design.notes[0] || "", design.errors.length ? "error" : "note");
  } catch (error) {
    if (token !== state.designToken) return;
    showDesignMessage(error.message);
  }
  if (!keepResult) showDesign();
  updateRunButton();
}

function applyCells(cells, selected) {
  state.cellNames = Object.fromEntries(cells.map((cell) => [cell.ontology_curie, cell.biosample_name]));
  fillSelect("cell", cells.map((cell) => [
    cell.ontology_curie, `${cell.biosample_name} · ${cell.ontology_curie} (${cell.n_tracks} tracks)`,
  ]), selected);
}

let modelToken = 0;
async function chooseMode(mode, { example = false } = {}) {
  if (!state.settings || state.busy || (liveOnly && mode !== "live")) return;
  const token = ++modelToken;
  state.mode = mode;
  for (const button of document.querySelectorAll("[data-mode]")) button.setAttribute("aria-pressed", button.dataset.mode === mode);
  element("run-error").hidden = true;
  element("key-form").hidden = mode === "demo" || !!(state.key || state.settings.hasKey);
  const priorCell = element("cell").value || (liveOnly ? state.settings.example.cell : "");
  if (mode === "demo") {
    element("mode-note").textContent = "Demo uses synthetic predictions.";
    applyCells(state.settings.demoCells, example ? state.settings.example.cell : priorCell);
    if (example) {
      applyDefaults();
      queueDesign({ keepResult: true });
      await loadResult("example", null, "window");
    } else {
      queueDesign();
    }
    return;
  }
  state.cellNames = {};
  fillSelect("cell", [["", "Loading cell types…"]]);
  element("mode-note").textContent = state.settings.hasKey && !state.key ? "Using the API key in .env." : "Find RNA-seq tracks through AlphaGenome.";
  queueDesign();
  try {
    const cells = await request("/api/cell-types?mode=live");
    if (token !== modelToken) return;
    if (!cells.length) throw new Error("AlphaGenome returned no human RNA-seq cell types.");
    applyCells(cells, priorCell);
    element("key-form").hidden = true;
    element("mode-note").textContent = state.key ? "Connected to AlphaGenome." : "Using the API key in .env.";
    queueDesign();
  } catch (error) {
    if (token !== modelToken) return;
    fillSelect("cell", [["", "Connect AlphaGenome to load cell types"]]);
    element("key-form").hidden = false;
    element("mode-note").textContent = state.key || state.settings.hasKey ? error.message : "Enter a key to connect to AlphaGenome.";
    updateRunButton();
  }
}

const geneField = element("gene");
const suggestions = element("gene-matches");
let geneTimer;
let geneToken = 0;
let selectedSuggestion = -1;
let geneMatches = [];
function closeSuggestions() {
  suggestions.hidden = true;
  geneField.setAttribute("aria-expanded", "false");
  geneField.removeAttribute("aria-activedescendant");
}

function selectGene(gene) {
  geneToken++;
  state.gene = gene;
  geneField.value = gene;
  closeSuggestions();
  element("gene-meta").textContent = "";
  if (element("preset").value === "custom") {
    element("preset").value = "tss";
    syncFields();
  }
  queueDesign();
}

function showSuggestions(items, message) {
  if (document.activeElement !== geneField) return;
  selectedSuggestion = -1;
  geneMatches = items;
  suggestions.replaceChildren();
  const labels = items.length ? items : [message || "No matching genes"];
  for (const [index, label] of labels.entries()) {
    const item = document.createElement("li");
    item.id = `gene-option-${index}`;
    item.textContent = label;
    item.role = "option";
    item.setAttribute("aria-selected", "false");
    if (items.length) item.addEventListener("click", () => selectGene(label));
    else item.setAttribute("aria-disabled", "true");
    suggestions.append(item);
  }
  suggestions.hidden = false;
  geneField.setAttribute("aria-expanded", "true");
}

geneField.addEventListener("input", () => {
  clearTimeout(geneTimer);
  const token = ++geneToken;
  const query = geneField.value.trim();
  state.gene = "";
  element("gene-meta").textContent = "";
  queueDesign();
  if (!query) {
    closeSuggestions();
    return;
  }
  showSuggestions([], "Looking up genes…");
  geneTimer = setTimeout(async () => {
    try {
      const params = new URLSearchParams({ q: query, mode: state.mode });
      const matches = await request("/api/genes?" + params);
      if (token === geneToken) showSuggestions(matches);
    } catch (error) {
      if (token === geneToken) showSuggestions([], error.message);
    }
  }, 190);
});

geneField.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeSuggestions();
  if (event.key === "Enter" && !state.gene) {
    event.preventDefault();
    const match = geneMatches[selectedSuggestion] || geneMatches[0];
    if (match) selectGene(match);
  }
  if (suggestions.hidden || !geneMatches.length || !["ArrowDown", "ArrowUp"].includes(event.key)) return;
  event.preventDefault();
  selectedSuggestion = event.key === "ArrowDown"
    ? Math.min(selectedSuggestion + 1, geneMatches.length - 1)
    : Math.max(0, selectedSuggestion - 1);
  for (const [index, node] of [...suggestions.children].entries()) {
    node.setAttribute("aria-selected", String(index === selectedSuggestion));
  }
  const selected = suggestions.children[selectedSuggestion];
  geneField.setAttribute("aria-activedescendant", selected.id);
  selected.scrollIntoView({ block: "nearest" });
});
suggestions.addEventListener("pointerdown", (event) => event.preventDefault());
geneField.addEventListener("blur", () => {
  const exact = geneMatches.find((gene) => gene.toUpperCase() === geneField.value.trim().toUpperCase());
  if (!state.gene && exact) selectGene(exact);
  closeSuggestions();
});

function rows(id, values) {
  const body = element(id);
  body.replaceChildren(...values.map((row) => {
    const tr = document.createElement("tr");
    for (const value of row) {
      const td = document.createElement("td");
      td.textContent = value;
      tr.append(td);
    }
    return tr;
  }));
}

function summaryBars(result) {
  const values = result.replicates.map((item) => item.perturbed_exon_sum);
  const average = result.summary.perturbed_exon_sum_mean;
  const sd = values.length > 1 ? Math.sqrt(values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1)) : 0;
  const ref = result.summary.reference_exon_sum;
  const max = Math.max(1, ref, average + sd, ...values);
  const width = (value) => Math.max(0, value) / max * 100 + "%";
  const container = element("summary-bars");
  container.replaceChildren();
  for (const [label, value] of [["Reference", ref], ["Perturbed", average]]) {
    const row = document.createElement("div");
    const perturbed = label === "Perturbed";
    row.className = perturbed ? "bar-row perturbed" : "bar-row";
    const caption = document.createElement("div");
    caption.className = "bar-caption";
    for (const text of [label, decimal.format(value) + (perturbed && sd > 0 ? " ± " + decimal.format(sd) : "")]) {
      const span = document.createElement("span");
      span.textContent = text;
      caption.append(span);
    }
    const track = document.createElement("div");
    track.className = "bar-track";
    const fill = document.createElement("div");
    fill.className = "bar-fill";
    fill.style.width = width(value);
    track.append(fill);
    if (perturbed && values.length > 1) {
      const range = document.createElement("div");
      range.className = "bar-sd";
      range.style.left = width(average - sd);
      range.style.width = width(average + sd - Math.max(0, average - sd));
      track.append(range);
      for (const sample of values) {
        const dot = document.createElement("div");
        dot.className = "bar-point";
        dot.style.left = width(sample);
        track.append(dot);
      }
    }
    row.append(caption, track);
    container.append(row);
  }
}

function renderResult(result) {
  const summary = result.summary;
  state.chart = result;
  state.showPreview = false;
  element("stage-title").textContent = "RNA-seq comparison";
  element("stage-context").textContent = [summary.gene, summary.cell_type.split(" (")[0], summary.perturbation].join(" / ");
  setSource(state.runId === "example" ? "Synthetic example" : summary.model.startsWith("Demo") ? "Synthetic result" : "AlphaGenome API", !summary.model.startsWith("Demo"));
  element("plot-title").textContent = "Signal tracks";
  element("plot-coordinate").textContent = result.view.label;
  fillSelect("track", result.tracks, result.track);
  element("track").title = result.tracks.find(([index]) => index === result.track)?.[1] || "";
  fillSelect("zoom", Object.entries(result.zooms), result.zoom);
  element("focus-region").setAttribute("aria-pressed", String(result.zoom === "region"));
  element("focus-region-label").textContent = result.zoom === "region" ? "Back to context window" : "Zoom to perturbed region";
  for (const id of ["plot-controls", "plot-legend", "metrics", "result-details", "exports"]) element(id).hidden = false;
  if (classroom) {
    element("technical-summary").hidden = false;
    interpretation.then(({ singleInterpretation }) => {
      if (state.chart !== result || state.showPreview) return;
      const { observation, takeaway } = singleInterpretation(summary, result.region.length);
      element("single-observation").textContent = observation;
      element("single-takeaway").textContent = takeaway;
      element("single-interpretation").hidden = false;
    });
  }
  element("legend-variation").hidden = summary.n_replicates <= 1;
  element("legend-replicates").textContent = summary.n_replicates > 1 ? `mean of ${summary.n_replicates}` : "";
  const fold = element("fold");
  fold.textContent = signed(summary.log2_fold_change_mean);
  fold.dataset.sign = summary.log2_fold_change_mean < 0 ? "negative" : "positive";
  if (summary.n_replicates > 1) {
    const variation = document.createElement("span");
    variation.className = "metric-sd";
    variation.textContent = ` ± ${summary.log2_fold_change_sd.toFixed(3)}`;
    fold.append(variation);
  }
  element("ref-metric").textContent = decimal.format(summary.reference_exon_sum);
  element("pert-metric").textContent = decimal.format(summary.perturbed_exon_sum_mean);
  element("coverage").textContent = percent.format(summary.gene_fraction_in_window);
  element("coverage-note").hidden = summary.gene_fraction_in_window >= 1;
  element("coverage-note").textContent = `Only exons inside this window contribute to the gene summary. Choose a larger context window to include more of ${summary.gene}.`;
  element("chart-status").hidden = false;
  element("chart-status").textContent = "Change = perturbed − reference.";
  element("result-settings").textContent = `${summary.region} · ${summary.n_replicates} ${summary.n_replicates === 1 ? "replicate" : "replicates"} · seed ${summary.seed}`;
  summaryBars(result);
  rows("replicate-rows", result.replicates.map((item) => [
    item.replicate, decimal.format(item.reference_exon_sum), decimal.format(item.perturbed_exon_sum),
    signed(item.log2_fold_change),
  ]));
  rows("qc-rows", result.qc.region_gc_perturbed.map((value, index) => [
    index + 1, percent.format(result.qc.region_gc_reference), percent.format(value),
    percent.format(result.qc.identity_to_reference[index]),
  ]));
  element("sequence-source").textContent = result.qc.sequence_source ? `Sequence source: ${result.qc.sequence_source}` : "";
  refreshDownloads();
  showChart();
}

function refreshDownloads() {
  if (!state.result || !state.runId) return;
  const params = new URLSearchParams({ track: state.result.track, zoom: state.result.zoom, bin: element("bins").value });
  for (const link of document.querySelectorAll("[data-export]")) {
    link.href = `/api/runs/${state.runId}/export/${link.dataset.export}?${params}`;
  }
}

async function loadResult(id, track = null, zoom = "window") {
  const token = ++state.resultToken;
  const params = new URLSearchParams({ zoom });
  if (track != null) params.set("track", track);
  try {
    const result = await request(`/api/runs/${id}/result?${params}`);
    if (token !== state.resultToken) return;
    if (id !== state.runId) {
      const span = state.settings.windows[formValues().window];
      element("bins").value = span > 2 ** 17 ? "128" : "1";
    }
    state.runId = id;
    state.result = result;
    renderResult(result);
  } catch (error) {
    if (token !== state.resultToken) return;
    element("run-error").textContent = error.message;
    element("run-error").hidden = false;
    if (!state.chart) showChart(error.message);
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (element("run").disabled) return;
  const data = formValues();
  element("run-error").hidden = true;
  element("run-progress").hidden = false;
  element("progress-bar").value = 0;
  element("progress-text").textContent = "Starting experiment…";
  setLocked(true);
  try {
    const { id } = await request("/api/runs", data);
    let status;
    do {
      status = await request(`/api/runs/${id}`);
      element("progress-bar").value = status.progress;
      element("progress-text").textContent = status.message;
      if (["queued", "running"].includes(status.phase)) await pause(375);
    } while (["queued", "running"].includes(status.phase));
    if (status.phase === "error") throw new Error(status.message);
    await loadResult(id);
    if (matchMedia("(max-width: 810px)").matches) element("stage-title").scrollIntoView({ block: "start" });
  } catch (error) {
    element("run-error").textContent = error.message;
    element("run-error").hidden = false;
  } finally {
    element("run-progress").hidden = true;
    setLocked(false);
  }
});

for (const id of ["cell", "window", "perturbation", "preset"]) {
  element(id).addEventListener("change", () => {
    syncFields();
    element("run-error").hidden = true;
    queueDesign();
  });
}
for (const id of ["upstream", "downstream", "replicates", "seed", "coordinates"]) {
  element(id).addEventListener("input", () => {
    if (id === "coordinates") {
      element("preset").value = "custom";
      syncFields();
    }
    showDesignMessage("");
    queueDesign({ delay: 240 });
  });
}
for (const button of document.querySelectorAll("[data-mode]")) {
  button.addEventListener("click", () => {
    if (button.dataset.mode !== state.mode) chooseMode(button.dataset.mode);
  });
}
element("load-example").addEventListener("click", () => chooseMode("demo", { example: true }));
element("preview-region").addEventListener("click", () => {
  state.showPreview = true;
  state.resultToken++;
  showDesign();
  element("stage-title").scrollIntoView({ block: "start" });
});
element("key-form").addEventListener("submit", (event) => {
  event.preventDefault();
  state.key = element("api-key").value.trim() || state.key;
  element("api-key").value = "";
  chooseMode("live");
});
for (const id of ["track", "zoom"]) {
  element(id).addEventListener("change", () => loadResult(state.runId, element("track").value, element("zoom").value));
}
element("bins").addEventListener("change", refreshDownloads);
function focusRegion() {
  if (!state.result || state.showPreview) return;
  const zoom = state.result.zoom === "region" ? "window" : "region";
  loadResult(state.runId, element("track").value, zoom);
}
element("focus-region").addEventListener("click", focusRegion);

function chartColors() {
  const palette = getComputedStyle(document.documentElement);
  return Object.fromEntries(
    ["ink", "muted", "line", "line-strong", "chart-ground", "reference", "perturbed", "interval", "copper", "gain", "loss"]
      .map((key) => [key.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()), palette.getPropertyValue("--" + key).trim()]),
  );
}
const colors = chartColors();
let geometry = null;
const chartFont = (size) => `${size}px -apple-system, BlinkMacSystemFont, sans-serif`;
const axisFont = (size) => `${size}px ui-monospace, Menlo, monospace`;

function drawLine(x1, y1, x2, y2, color, width = 1) {
  context.beginPath();
  context.strokeStyle = color;
  context.lineWidth = width;
  context.moveTo(x1, y1);
  context.lineTo(x2, y2);
  context.stroke();
}

function drawText(text, x, y, color, font, align = "left") {
  context.fillStyle = color;
  context.font = font;
  context.textAlign = align;
  context.fillText(text, x, y);
}

function drawGene(data, xAt, y, left, right) {
  const range = data.gene;
  const start = Math.max(data.view.start, range.start);
  const end = Math.min(data.view.end, range.end);
  if (start < end) drawLine(xAt(start), y, xAt(end), y, colors.ink);
  context.fillStyle = colors.ink;
  for (const [a, b] of data.exons) {
    const x1 = Math.max(left, xAt(a));
    const x2 = Math.min(right, xAt(b));
    if (x2 > x1) context.fillRect(x1, y - 5, Math.max(1, x2 - x1), 10);
  }
  const tss = xAt(range.tss);
  if (tss >= left && tss <= right) {
    const direction = range.strand === "+" ? 1 : -1;
    const endArrow = Math.max(left + 5, Math.min(right - 5, tss + 18 * direction));
    drawLine(tss, y - 16, tss, y - 5, colors.ink);
    drawLine(tss, y - 16, endArrow, y - 16, colors.ink);
    drawLine(endArrow - 4 * direction, y - 19, endArrow, y - 16, colors.ink);
    drawLine(endArrow - 4 * direction, y - 13, endArrow, y - 16, colors.ink);
    drawText(`${range.gene_name} (${range.strand})`, Math.max(left + 32, Math.min(right - 32, tss)), y + 22, colors.ink, chartFont(12), "center");
  }
}

function drawChart() {
  const data = state.chart;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!data || !width || !height) return;
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, width, height);
  const narrow = width < 510;
  const left = narrow ? 42 : 72;
  const right = width - (narrow ? 13 : 30);
  const top = 37;
  const bottom = height - 47;
  const plotWidth = right - left;
  if (plotWidth <= 0) return;
  const { start, end, chrom } = data.view;
  const xAt = (value) => left + (value - start) / (end - start) * plotWidth;
  const positionAt = (px) => start + (px - left) / plotWidth * (end - start);
  const intervalX1 = Math.max(left, xAt(data.region.start));
  const intervalX2 = Math.min(right, xAt(data.region.end));
  const showInterval = data.view.chrom === data.region.chrom && intervalX1 < intervalX2;
  const divisions = narrow ? 2 : width < 760 ? 4 : 6;
  const step = (end - start - 1) / divisions;
  geometry = { left, right, top, bottom, positionAt, xAt, intervalX1, intervalX2, showInterval };

  context.fillStyle = colors.chartGround;
  context.fillRect(0, 0, width, height);
  drawLine(left, bottom, right, bottom, colors.lineStrong);
  for (let index = 0; index <= divisions; index++) {
    const pos = start + step * index;
    const x = xAt(pos);
    drawLine(x, top, x, bottom, colors.line);
    drawLine(x, bottom, x, bottom + 5, colors.lineStrong);
    drawText(number.format(Math.round(pos) + 1), x, bottom + 18, colors.muted, axisFont(narrow ? 9 : 11),
      index === 0 ? "left" : index === divisions ? "right" : "center");
  }
  drawText(chrom + " position (bp)", (left + right) / 2, height - 12, colors.muted, chartFont(12), "center");
  if (showInterval) {
    context.fillStyle = colors.interval;
    context.globalAlpha = .55;
    context.fillRect(intervalX1, top, Math.max(2, intervalX2 - intervalX1), bottom - top);
    context.globalAlpha = 1;
    drawLine(intervalX1, top, intervalX1, bottom, colors.copper, .8);
    drawLine(intervalX2, top, intervalX2, bottom, colors.copper, .8);
    drawLine(intervalX1, top, intervalX2, top, colors.copper, 2);
    const mid = Math.max(left + 72, Math.min(right - 72, (intervalX1 + intervalX2) / 2));
    drawText("Perturbed region", mid, top - 11, colors.copper, chartFont(12), "center");
  }

  if (data.design) {
    const center = (top + bottom) / 2;
    drawText("Gene", 10, center + 4, colors.muted, chartFont(11));
    drawGene(data, xAt, center, left, right);
    return;
  }

  const signals = [data.reference, data.perturbed];
  const difference = data.perturbed.map((value, i) => value - data.reference[i]);
  const max = Math.max(0.0001, ...data.reference, ...data.perturbed.map((v, i) => v + data.sd[i]));
  const deltaMax = Math.max(.0001, ...difference.map(Math.abs));
  const plotEnd = top + (bottom - top) * .57;
  const deltaEnd = bottom - 44;
  const mid = (plotEnd + deltaEnd) / 2;
  const signalY = (value) => plotEnd - 10 - value / max * (plotEnd - top - 24);
  const deltaY = (value) => mid - value / deltaMax * (deltaEnd - plotEnd - 15) / 2;
  for (const fraction of [0, .5, 1]) {
    const value = max * fraction;
    const y = signalY(value);
    drawLine(left, y, right, y, colors.line);
    drawText(decimal.format(value), left - 8, y + 4, colors.muted, axisFont(10), "right");
  }
  drawText("RNA-seq", 10, top - 11, colors.muted, chartFont(11));
  drawLine(left, plotEnd, right, plotEnd, colors.lineStrong);
  drawLine(left, mid, right, mid, colors.lineStrong);
  drawLine(left, deltaEnd, right, deltaEnd, colors.lineStrong);
  drawText("Change", narrow ? 5 : 10, plotEnd + 14, colors.muted, chartFont(narrow ? 9 : 11));
  drawText("0", left - 8, mid + 4, colors.muted, axisFont(10), "right");
  drawText("Gene", 10, deltaEnd + 21, colors.muted, chartFont(11));

  function curve(values, yAt, color, weight, dashes = []) {
    context.beginPath();
    context.strokeStyle = color;
    context.lineWidth = weight;
    context.setLineDash(dashes);
    for (const [i, x] of data.x.entries()) {
      const px = xAt(x);
      const py = yAt(values[i]);
      if (i === 0) context.moveTo(px, py);
      else context.lineTo(px, py);
    }
    context.stroke();
    context.setLineDash([]);
  }
  if (data.summary.n_replicates > 1) {
    context.beginPath();
    context.fillStyle = "#b9d4da";
    context.globalAlpha = .75;
    for (const [i, pos] of data.x.entries()) {
      const y = signalY(data.perturbed[i] + data.sd[i]);
      if (i === 0) context.moveTo(xAt(pos), y);
      else context.lineTo(xAt(pos), y);
    }
    for (let i = data.x.length - 1; i >= 0; i--) {
      context.lineTo(xAt(data.x[i]), signalY(Math.max(0, data.perturbed[i] - data.sd[i])));
    }
    context.closePath();
    context.fill();
    context.globalAlpha = 1;
  }
  curve(signals[0], signalY, colors.reference, 1.8);
  curve(signals[1], signalY, colors.perturbed, 1.75, [5, 2.5]);
  for (const [sign, color] of [[1, colors.gain], [-1, colors.loss]]) {
    context.beginPath();
    context.moveTo(xAt(data.x[0]), mid);
    for (const [i, value] of difference.entries()) {
      context.lineTo(xAt(data.x[i]), value * sign > 0 ? deltaY(value) : mid);
    }
    context.lineTo(xAt(data.x.at(-1)), mid);
    context.closePath();
    context.fillStyle = color;
    context.globalAlpha = .62;
    context.fill();
    context.globalAlpha = 1;
  }
  drawGene(data, xAt, deltaEnd + 16, left, right);

  if (state.hover !== null) {
    const index = state.hover;
    const x = xAt(data.x[index]);
    drawLine(x, top, x, bottom, colors.ink, .8);
    for (const [value, color] of [[data.reference[index], colors.reference], [data.perturbed[index], colors.perturbed]]) {
      context.beginPath();
      context.arc(x, signalY(value), 3.25, 0, 2 * Math.PI);
      context.fillStyle = color;
      context.fill();
    }
  }
}

new ResizeObserver(drawChart).observe(canvas);
canvas.addEventListener("pointermove", (event) => {
  const data = state.chart;
  const frame = geometry;
  if (!data || data.design || !frame) return;
  const { offsetX: x, offsetY: y } = event;
  const inPlot = x >= frame.left && x <= frame.right && y >= frame.top && y <= frame.bottom;
  const tip = element("plot-tooltip");
  canvas.style.cursor = inPlot && frame.showInterval && x >= frame.intervalX1 && x <= frame.intervalX2 ? "zoom-in" : "crosshair";
  if (!inPlot) {
    if (state.hover !== null) {
      state.hover = null;
      tip.hidden = true;
      drawChart();
    }
    return;
  }
  const pos = frame.positionAt(x);
  let first = 0;
  let last = data.x.length - 1;
  while (first < last) {
    const midpoint = Math.floor((first + last) / 2);
    if (data.x[midpoint] < pos) first = midpoint + 1;
    else last = midpoint;
  }
  if (first && pos - data.x[first - 1] < data.x[first] - pos) first--;
  state.hover = first;
  const ref = data.reference[first];
  const pert = data.perturbed[first];
  tip.textContent = [
    `${data.view.chrom}:${number.format(Math.round(data.x[first]) + 1)}`,
    `Reference   ${decimal.format(ref)}`, `Perturbed   ${decimal.format(pert)}`, `Change      ${signed(pert - ref, 1)}`,
  ].join("\n");
  tip.hidden = false;
  tip.style.left = Math.max(4, Math.min(x + 12, canvas.clientWidth - tip.offsetWidth - 4)) + "px";
  tip.style.top = Math.max(4, Math.min(y + 12, canvas.clientHeight - tip.offsetHeight - 4)) + "px";
  drawChart();
});
canvas.addEventListener("pointerleave", () => {
  if (state.hover === null) return;
  state.hover = null;
  element("plot-tooltip").hidden = true;
  drawChart();
});
canvas.addEventListener("click", (event) => {
  if (geometry?.showInterval && event.offsetY >= geometry.top && event.offsetY <= geometry.bottom &&
    event.offsetX >= geometry.intervalX1 && event.offsetX <= geometry.intervalX2) focusRegion();
});

async function bootstrap() {
  try {
    state.settings = await request("/api/state");
    element("replicates").max = state.settings.maxReplicates;
    if (liveOnly) {
      if (classroom) {
        state.settings.classroom = await request("/api/classroom");
        applyClassroom("near");
        classroom.disabled = false;
      } else {
        applyDefaults();
      }
      await chooseMode("live");
    } else {
      await chooseMode("demo", { example: true });
    }
  } catch (error) {
    showChart(error.message + " Restart the local dashboard, then reload this page.");
  }
}
bootstrap();
