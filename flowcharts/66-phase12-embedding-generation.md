# Embedding generation

```mermaid
flowchart LR
  N0["Chunk batch"]
  N1["Provider selection"]
  N0 --> N1
  N1 -->|External data explicitly authorized| N2["OpenAI API"]
  N1 -->|Internal network| N3["Ollama service"]
  N2 -->|Success| N4["Dimension validation"]
  N2 -->|HTTP 429| N5["Classify provider error"]
  N5 -->|insufficient_quota or credit_balance_exhausted| N6["Quota exhausted"]
  N5 -->|Other 429| N7["Rate limited"]
  N3 --> N4
  N3 --> N8["Persistent model volume"]
  N3 --> N9["Egress only for model downloads"]
```
