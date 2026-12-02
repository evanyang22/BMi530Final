# Version 2 UML

## Class diagram

```mermaid
classDiagram
  class Dashboard {
    +do_POST()
    +send_run()
  }
  class Experiments {
    +start()
    +start_method_check()
  }
  class Job {
    phase
    comparison
    reference
    method_check
  }
  class ExperimentRunner {
    +run_regions()
  }
  class ReferencePrediction {
    sequence
    tracks
  }
  class AlphaGenomeClient {
    +predict_rna_seq()
  }
  class ResultsProcessor {
    +replicate_summary()
    +gene_summary()
  }
  Dashboard --> Experiments : schedules runs
  Experiments "1" *-- "0..*" Job : tracks work
  Job "1" o-- "0..1" Job : method check
  Job "1" o-- "0..1" ReferencePrediction : original sequence and tracks
  Experiments --> ExperimentRunner : runs prediction jobs
  ExperimentRunner --> AlphaGenomeClient : requests tracks
  ExperimentRunner --> ReferencePrediction : creates or reuses
  Dashboard --> ResultsProcessor : scores selected track
```

## Sequence diagram

```mermaid
sequenceDiagram
  actor Student
  participant UI as Version 2 browser
  participant API as Python dashboard
  participant Runner as ExperimentRunner
  participant AG as AlphaGenome
  participant Score as ResultsProcessor
  Student->>UI: Choose a gene, cell type and window in Single region
  UI->>API: Preview comparison with the same target settings
  API-->>UI: Eight upstream intervals and effective window
  Student->>UI: Run comparison
  UI->>API: POST /api/comparisons
  API-->>UI: Return job ID
  API->>Runner: Run eight masked intervals
  Runner->>AG: Predict unedited window once
  AG-->>Runner: Reference tracks
  loop Each of eight intervals
    Runner->>AG: Predict one masked sequence
    AG-->>Runner: Masked tracks
  end
  UI->>API: Read completed comparison summary
  API->>Score: Sum predicted signal over TP53 exons
  API-->>UI: Region scores and near/far medians
  UI-->>Student: Map, comparisons and rule-based takeaway
  Student->>UI: Run method check
  UI->>API: POST method-check for the same comparison
  API->>Runner: Reuse the original sequence and tracks
  loop Three shuffles per interval
    Runner->>AG: Predict one shuffled sequence
    AG-->>Runner: Shuffled tracks
  end
  UI->>API: Read updated comparison summary
  API->>Score: Score the same exon positions and RNA-seq track
  API-->>UI: Masking results, shuffle runs and group medians
  UI-->>Student: Show whether the pattern held across methods
```
