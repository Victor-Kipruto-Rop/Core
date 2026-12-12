# Grounded RAG answer workflow

The authenticated workspace retrieval result is rechecked against current
document access before it can become answer evidence. Runs persist abstentions,
provider failures, and completed answers with validated citations.

```mermaid
flowchart TD
  Q["Authenticated workspace question"]
  A["Verify conversation owner and workspace access"]
  R["Hybrid retrieval with current document ACL checks"]
  P["Persist retrieval run and evidence"]
  S{"Evidence sufficient?"}
  AB["Persist abstention; do not call provider"]
  E{"Provider and every source explicitly allow external LLM use?"}
  DENY["Persist authorization failure"]
  G["Generate from grounded evidence"]
  C{"All citations reference retrieved evidence?"}
  FAIL["Persist provider or citation failure"]
  DONE["Persist answer, citations, and usage"]
  Q --> A --> R --> P --> S
  S -->|No| AB
  S -->|Yes| E
  E -->|No| DENY
  E -->|Yes| G --> C
  C -->|No| FAIL
  C -->|Yes| DONE
```
