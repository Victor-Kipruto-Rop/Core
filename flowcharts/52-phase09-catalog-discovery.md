# Phase 09 catalog discovery and governance

```mermaid
flowchart LR
    member[Workspace member] -->|datasets.read| dashboard[Data catalog dashboard]
    dashboard -->|workspace-scoped query| api[FastAPI catalog API]
    api -->|tenant predicate + filters| database[(PostgreSQL)]
    database --> datasets[Dataset metadata]
    database --> schemas[Dataset and version schemas]
    database --> search[GIN full-text index]
    database --> glossary[Workspace glossary terms]
    datasets --> search
    schemas --> search
    glossary --> search
    search --> api
    api -->|ranked metadata only| dashboard

    editor[Authorized catalog editor] -->|datasets.update| mutation[Metadata update API]
    mutation -->|workspace-scoped update| datasets
    mutation --> audit[Audit field names only]
    mutation --> dashboard

    processing[Validated processing output] -->|infer schema; no record values| schemas
    profile[Safe versioned profile] -->|field counts and types only| dashboard
    dashboard -->|datasets.update; reviewed override| classifications[Field classifications]
    classifications -->|field-name suggestions are not verdicts| dashboard
    editor -->|datasets.update| glossary_edit[Glossary create, edit, delete]
    glossary_edit -->|workspace-scoped; field links validated| glossary
    glossary -->|searchable terms and definitions| dashboard

    data_source[Recorded data source] -->|Dataset.data_source_id| datasets
    pipeline_run[Recorded pipeline run] -->|DatasetVersion.pipeline_run_id| version[Dataset version]
    processing_run[Completed processing run] -->|output URI matches version URI| version
    processing_run -->|explicit rename/cast contract| columns[Column lineage]
    version -->|recorded manifest reference| manifest[Version manifest node]
    version -->|version_of| datasets
```

See [Mermaid source](52-phase09-catalog-discovery.mmd). Workspace-scoped
catalog search indexes registered metadata and schema names. Processing writes
safe versioned profiles; authorized members review field classifications and
manage glossary terms linked to validated dataset fields. Lineage shows only
recorded source, run, version, manifest, and explicit transformation links.
Field-name suggestions are not a safety verdict, and storage paths or record
values are not returned.
