const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const comparisonThreshold = 0.05;

export function distanceLabel(region) {
  return `${number.format(region.offset)}–${number.format(region.offset + region.interval.length - 1)} bp upstream`;
}

export function singleInterpretation(summary, length) {
  const { gene, perturbation, reference_exon_sum: reference, perturbed_exon_sum_mean: altered } = summary;
  const within = summary.gene_fraction_in_window < 1 ? " within this window" : "";
  const signal = `the predicted ${gene} exon signal${within}`;
  const size = new Intl.NumberFormat("en-US").format(length);
  const method = perturbation === "N-masking" ? `Masking these ${size} DNA letters` : `Shuffling these ${size} DNA letters`;
  const prefix = summary.n_replicates > 1 ? "On average, " : "";
  if (reference <= 0) return {
    observation: "The original prediction has zero signal across the included exons.",
    takeaway: altered > 0 ? `${method} produced ${signal} above zero. A percent change needs a nonzero reference.` :
      "Both exon sums are zero. A percent change needs a nonzero reference.",
  };
  const ratio = altered / reference;
  if (percent.format(ratio) === "100%") return {
    observation: "The predicted exon signal rounds to 100% of the original level.",
    takeaway: `${method} left ${signal} essentially unchanged in this run.`,
  };
  const direction = ratio < 1 ? "fell" : "rose";
  const subject = prefix ? "On average, the" : "The";
  return {
    observation: `${subject} predicted RNA signal ${direction} to ${percent.format(ratio)} of the original level.`,
    takeaway: `${method} ${ratio < 1 ? "lowered" : "raised"} ${signal} by ${percent.format(Math.abs(ratio - 1))}${prefix ? " on average" : ""}.`,
  };
}

function hasMedians(medians) {
  return Number.isFinite(medians.near) && Number.isFinite(medians.far);
}

function groupObservation(medians, method) {
  return `With ${method}, the typical remaining signal was ${percent.format(medians.near)} near the start and ${percent.format(medians.far)} farther upstream.`;
}

function gap(medians) {
  return medians.far - medians.near;
}

function direction(medians) {
  const difference = gap(medians);
  return Math.abs(difference) + Number.EPSILON < comparisonThreshold ? 0 : Math.sign(difference);
}

function groupName(sign) {
  return sign > 0 ? "near-start" : "farther-upstream";
}

function percentagePoints(fraction) {
  return `${number.format(100 * Math.abs(fraction))} percentage points`;
}

function groupFinding(medians, label) {
  const sign = direction(medians);
  if (!sign) return `With ${label}, the two groups' typical signals were less than five percentage points apart.`;
  const group = groupName(sign);
  const lower = Math.min(medians.near, medians.far);
  const higher = Math.max(medians.near, medians.far);
  const effect = lower < 1 && higher <= 1 ? "a larger predicted drop" : "lower predicted remaining signal";
  return `The ${group} regions showed ${effect} with ${label}. The gap between their typical signals was ${percentagePoints(gap(medians))}.`;
}

function comparisonTakeaway(mask, shuffle) {
  if (!shuffle || !hasMedians(shuffle)) return groupFinding(mask, "masking");
  const first = direction(mask);
  const second = direction(shuffle);
  if (!first && !second) {
    return "The typical signals for near and far regions were less than five percentage points apart with both methods.";
  }
  if (first && second && first !== second) {
    return `The ${groupName(first)} group had lower predicted signal with masking. Shuffling reversed the ordering. The ${groupName(second)} group was lower by ${percentagePoints(gap(shuffle))}.`;
  }
  if (!first || !second) {
    return `${groupFinding(first ? mask : shuffle, first ? "masking" : "shuffling")} The groups were similar with ${first ? "shuffling" : "masking"}.`;
  }
  return `In the tested regions, the ${groupName(first)} group had lower predicted remaining signal with both methods. The gap was ${percentagePoints(gap(mask))} with masking and ${percentagePoints(gap(shuffle))} with shuffling.`;
}

function strongestLocation(regions) {
  const ranked = regions.filter((region) => Number.isFinite(region.fraction))
    .map((region) => ({ region, change: Math.abs(region.fraction - 1) }))
    .sort((a, b) => b.change - a.change);
  const strongest = ranked[0];
  if (!strongest || strongest.change + Number.EPSILON < comparisonThreshold) return "";
  const amount = percent.format(strongest.change);
  const tied = ranked.length > 1 && percent.format(ranked[1].change) === amount;
  const move = strongest.region.fraction < 1 ? "fell" : "rose";
  return `With masking, ${distanceLabel(strongest.region)} showed ${tied ? "one of the largest changes" : "the largest change"}. Its predicted signal ${move} by ${amount} relative to the reference.`;
}

export function summarizeComparison({ gene, cellType, windowLabel, geneFraction, width, regions, medians, shuffleMedians }) {
  const context = `For ${gene.gene_name} in ${cellType}, we masked ${regions.length} upstream regions in a ${windowLabel} window, one ${number.format(width)} bp interval at a time.` +
    (geneFraction < 1 ? ` The score uses exons within this window, which covers ${percent.format(geneFraction)} of the gene.` : "");
  if (!hasMedians(medians)) return {
    context,
    observation: "The reference has zero predicted exon signal for this track, so remaining percentages are unavailable.",
    takeaway: "The results do not support a percentage comparison between the near and far groups on this track.",
    location: "",
  };
  const observation = groupObservation(medians, "masking") +
    (shuffleMedians && hasMedians(shuffleMedians) ? " " + groupObservation(shuffleMedians, "shuffling") : "");
  return {
    context,
    observation,
    takeaway: comparisonTakeaway(medians, shuffleMedians),
    location: strongestLocation(regions),
  };
}
