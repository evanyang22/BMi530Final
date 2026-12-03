# Perturbation Lab UML

Perturbation Lab serves two live AlphaGenome workspaces at `/`. The React app shares the gene, cell type, context window, editing method, and RNA-seq track preference between **Single Region** and **Comparison**. The Python server resolves the genomic intervals, schedules prediction jobs, and returns results for the selected RNA-seq track.

## Frontend component diagram

The boxes represent React components, modules, and UI controls. The arrows show rendering and data dependencies.

```mermaid
flowchart TB
  Page["/ · Vite entry point"]
  Page --> App["LabApp · shared draft, track, connection and appearance"]

  App --> Header["Header · workspace switch, API status and appearance"]
  Header --> Panels["Sheet · connection or appearance"]
  App --> Settings["ExperimentFields · gene, cell, window and edit"]
  Settings --> Search["GeneSearch · annotation suggestions"]
  App --> Single["SingleRegion · one DNA interval"]
  App --> Compare["Comparison · eight upstream intervals"]
  App --> DNA["DnaParticleBackground"]

  Single --> Preview["GenomePreview · gene, exons and edit"]
  Single --> Signal["SignalPlot · reference, perturbed and change"]
  Single --> Details["Experiment Results · exon sums, replicates and sequence quality control"]
  Compare --> Locus["ComparisonLocus · gene, exons, TSS and intervals 1–8"]
  Compare --> Bars["RemainingSignal · bars and individual shuffle dots"]
  Compare --> Signal
  Single --> Explain["interpretation.js · result summaries"]
  Compare --> Conclusion["Conclusion · group medians and interval to inspect"]

  App --> Resources["useResource · metadata, designs and results"]
  Search --> Resources
  Single --> Resources
  Compare --> Resources
  Single --> Jobs["useJob · submit, poll and resume"]
  Compare --> Jobs
  Resources --> API["Dashboard · same-origin JSON API"]
  Jobs --> API

  DNA --> Scene["mountDnaScene · Three.js and canvas fallback"]
  Scene --> Config["dnaConfig · geometry, color, motion and rendering limits"]
```

- **Navigation and appearance.** `LabApp` uses URL hashes and remembers each workspace’s scroll position. The scroll-aware header keeps the logo in place as the wordmark and controls fade. Frosted and Liquid Glass are workspace-specific appearance settings.
- **Setup and connection.** Single Region starts with TP53, K562, and the first 500 bp upstream of the transcription start (TSS). The inline setup card supports a gene search, cell type, context window, and an interval defined relative to the TSS, by gene body, or by custom coordinates. Both workspaces use N-masking, GC shuffle, or dinucleotide shuffle. Each shuffle method uses five replicates with seed 0. The plug indicator reflects whether live RNA-seq cell types loaded. The server can read `ALPHAGENOME_API_KEY` from its environment or local `.env`. A key pasted into the connection sheet lives in browser memory and is sent as a Bearer header when the request needs it.
- **Results and background.** The plots share genomic coordinates and support track selection and zoom. The particle background handles pointer interaction independently, caps its pixel ratio and frame rate through configuration, and respects reduced motion.

## Backend class diagram

```mermaid
classDiagram
  direction TB

  class Dashboard {
    +do_GET()
    +do_POST()
    +api_key()
    +send_run()
  }
  class Experiments {
    +start()
    +get()
  }
  class Job {
    +phase
    +progress
    +message
    +exons
    +status()
  }
  class ExperimentRunner {
    +run_regions()
    +predict_region()
  }
  class ExperimentParameters {
    +ontology_curie
    +window_length
    +n_replicates
    +seed
    +region_offsets()
    +validate()
  }
  class PerturbationType {
    <<enumeration>>
    N_MASK
    GC_SHUFFLE
    DINUC_SHUFFLE
  }
  class GeneAnnotation {
    +search()
    +gene()
    +merged_exons()
  }
  class GeneInfo {
    +gene_name
    +strand
    +tss
  }
  class GenomicRegion {
    +chrom
    +start
    +end
    +contains()
    +intersect()
    +to_ucsc()
  }
  class SequenceProvider {
    <<interface>>
    +fetch()
  }
  class UCSCSequenceProvider {
    +fetch()
  }
  class PredictionClient {
    <<interface>>
    +rna_seq_cell_types()
    +predict_rna_seq()
  }
  class AlphaGenomeClient {
    +rna_seq_cell_types()
    +predict_rna_seq()
  }
  class ExperimentResult {
    +params
    +window
    +reference
    +perturbed
    +qc
  }
  class TrackSet {
    +values
    +metadata
    +resolution
  }
  class ResultsProcessor {
    +track_options()
    +replicate_summary()
    +gene_summary()
  }

  Dashboard --> Experiments : submits and reads jobs
  Dashboard ..> GeneAnnotation : finds genes and exons
  Dashboard ..> ExperimentParameters : builds validated plans
  Dashboard ..> AlphaGenomeClient : loads live cell types
  Dashboard ..> ResultsProcessor : selects and scores a track
  Experiments "1" *-- "0..*" Job : manages runs
  Job --> "0..*" ExperimentResult : single result or comparison results
  Experiments ..> ExperimentRunner : calls through run_regions
  ExperimentRunner --> SequenceProvider : fetches hg38 sequence
  ExperimentRunner --> PredictionClient : requests predictions
  SequenceProvider <|.. UCSCSequenceProvider
  PredictionClient <|.. AlphaGenomeClient
  ExperimentRunner ..> ExperimentResult : produces
  GeneAnnotation ..> GeneInfo : resolves
  ExperimentParameters --> GeneInfo : target gene
  ExperimentParameters --> GenomicRegion : edit and context window
  ExperimentParameters --> PerturbationType : method
  ExperimentResult --> ExperimentParameters : applied plan
  ExperimentResult --> TrackSet : reference and perturbed tracks
  ResultsProcessor --> ExperimentResult : scores against the same reference
```

Python intervals and the plot data use zero-based starts and exclusive ends. Displayed chromosome coordinates are one-based and inclusive. The TSS is the first transcribed base on either strand, so upstream points to the left on the forward strand and to the right on the reverse strand. The scored exon positions are clipped to the context window.

## Single Region sequence

```mermaid
sequenceDiagram
  actor User
  participant UI as LabApp / SingleRegion
  participant API as Dashboard
  participant Jobs as Experiments
  participant Runner as ExperimentRunner
  participant UCSC as UCSC hg38
  participant AG as AlphaGenome
  participant Score as ResultsProcessor

  Student->>UI: Edit the inline setup fields
  UI->>API: POST /api/design
  API-->>UI: Gene, exons, edit, context window and validation
  UI-->>Student: Show the genomic preview

  Student->>UI: Run Prediction
  UI->>API: POST /api/runs
  API->>Jobs: Queue a validated plan
  API-->>UI: 202 Accepted with run ID
  par Background prediction
    Jobs->>Runner: Run the single-region plan
    Runner->>UCSC: Fetch the reference context window
    UCSC-->>Runner: Original DNA sequence
    Runner->>AG: Predict the original sequence once
    AG-->>Runner: Reference RNA-seq tracks
    loop One mask or five shuffle replicates
      Runner->>Runner: Edit only the selected interval
      Runner->>AG: Predict the edited context sequence
      AG-->>Runner: Perturbed RNA-seq tracks
    end
    Runner-->>Jobs: Return result and sequence QC
  and Browser progress
    loop Until done or error
      UI->>API: GET /api/runs/{id}
      API-->>UI: Phase, progress and message
    end
  end

  loop On completion or after changing track or zoom
    UI->>API: GET /api/runs/{id}/result with track and zoom
    API->>Score: Read the same track and summarize its exon signal
    Score-->>API: Tracks, exon scores and replicate metrics
    API-->>UI: Aligned plot series, coordinates, summaries and QC
    UI-->>Student: RNA-seq Signal and Experiment Results
  end
```

`SignalPlot` computes **Change = perturbed − reference** from the aligned series. The zoom selector changes the plotted span. The technical metrics summarize the selected RNA-seq track across exons in the experiment window.

## Comparison sequence

```mermaid
sequenceDiagram
  actor Student
  participant UI as Comparison
  participant API as Dashboard
  participant Jobs as Experiments
  participant Runner as ExperimentRunner
  participant UCSC as UCSC hg38
  participant AG as AlphaGenome
  participant Score as ResultsProcessor

  Student->>UI: Open Comparison with the shared target and method
  UI->>API: POST /api/comparisons/design
  API->>API: Place four near and four farther upstream intervals
  API-->>UI: Eight 500 bp intervals, gene, exons and selected window
  UI-->>Student: Show the numbered intervals on the gene map
  Student->>UI: Run Comparison
  UI->>API: POST /api/comparisons
  API->>Jobs: Queue eight intervals using the applied method
  API-->>UI: 202 Accepted with comparison ID
  par Background prediction
    Jobs->>Runner: Run all plans with one shared reference window
    Runner->>UCSC: Fetch the reference context window once
    UCSC-->>Runner: Original DNA sequence
    Runner->>AG: Predict the original sequence once
    AG-->>Runner: Reference RNA-seq tracks
    loop Eight intervals
      loop One mask or five shuffle replicates
        Runner->>AG: Predict with one interval edited
        AG-->>Runner: Perturbed RNA-seq tracks
      end
    end
    Runner-->>Jobs: Return eight results scored against the shared reference
  and Browser progress
    loop Until done or error
      UI->>API: GET /api/comparisons/{id}
      API-->>UI: Phase, progress and message
    end
  end

  UI->>API: GET /api/comparisons/{id}/summary
  API->>Score: Score each interval on the same RNA-seq track
  API-->>UI: Remaining signal by interval and run, and near/far medians
  UI-->>Student: Show mean bars, shuffle dots and the conclusion
  Student->>UI: Select an interval on the map or chart
  UI->>API: GET /api/comparisons/{id}/result with region, track and zoom
  API-->>UI: RNA-seq plot data for that interval
```

Comparison uses the selected 100 KB, 500 KB, or 1 MB window for all eight intervals. There are nine predictions for N-masking and 41 for each shuffle method. **Remaining signal** is the perturbed exon sum divided by the reference exon sum on the same track. The percentage is unavailable when the reference exon sum is zero. The numbered intervals control the selected result. Changing the RNA-seq track updates both the summary and the detail plot.

## Source

- [React workspace and components](../web/src/LabApp.tsx)
- [Browser API hooks](../web/src/labApi.ts)
- [Particle scene and rendering lifecycle](../web/src/dnaScene.ts)
- [Dashboard routes and job manager](../app.py)
- [Experiment model and AlphaGenome client](../scripts/experiment.py)
- [Genome annotations and sequence provider](../scripts/genome.py)
- [RNA-seq result processing](../scripts/results.py)

## Simplified feature diagram

```mermaid
flowchart TB
  App["Perturbation Lab"]
  App --> Setup["Shared setup<br/>Gene, cell type, window and method"]
  Setup --> Single["Single Region"]
  Setup --> Compare["Comparison"]
  Single --> One["Test one DNA interval<br/>View the predicted RNA-seq change"]
  Compare --> Eight["Test eight upstream intervals<br/>Compare predicted RNA signal remaining"]
```
