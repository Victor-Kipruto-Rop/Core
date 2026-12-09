# Embedding generation

```mermaid
flowchart LR
  N0["Chunk batch"]
  N1["Provider selection"]
  N0 --> N1
  N1 -->|External data explicitly authorized| N2["OpenAI API"]
  N1 -->|Internal network| N3["Ollama service"]
  N2 --> N4["Dimension validation"]
  N3 --> N4
  N3 --> N5["Persistent model volume"]
  N3 --> N6["Egress only for model downloads"]
```
