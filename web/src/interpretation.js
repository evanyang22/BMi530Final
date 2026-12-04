const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

export function distanceLabel(region) {
  return `${number.format(region.offset)}–${number.format(region.offset + region.interval.length - 1)} bp upstream`;
}

export function singleInterpretation(summary, length) {
  const { gene, perturbation, reference_exon_sum: reference, perturbed_exon_sum_mean: altered } = summary;
  const within = summary.gene_fraction_in_window < 1 ? " within this window" : "";
  const signal = `the predicted ${gene} exon signal${within}`;
  const size = number.format(length);
  const method = perturbation === "N-masking" ? `Masking these ${size} DNA letters` : `Shuffling these ${size} DNA letters`;
  const averaged = summary.n_replicates > 1;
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
  const subject = averaged ? "On average, the" : "The";
  return {
    observation: `${subject} predicted RNA signal ${direction} to ${percent.format(ratio)} of the original level.`,
    takeaway: `${method} ${ratio < 1 ? "lowered" : "raised"} ${signal} by ${percent.format(Math.abs(ratio - 1))}${averaged ? " on average" : ""}.`,
  };
}
