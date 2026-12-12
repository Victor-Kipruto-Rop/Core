# ADR-035: Authorized OpenAI provider egress

- Status: Accepted.
- Context: Phase 12 embedding jobs use OpenAI from workers and Phase 13 generation calls use OpenAI from the API. Ollama must remain optional so OpenAI deployments do not pull or wait for a local model. Provider requests can contain workspace content and require explicit authorization.
- Decision:
  - Keep OpenAI credentials in local/runtime environment configuration; never expose them to the dashboard.
  - Permit API and worker containers to reach the dedicated provider-egress network. Application authorization remains mandatory before sending content: embedding calls require both knowledge-base authorization and per-document authorization; LLM calls require the global provider authorization and the caller's content authorization.
  - Make Ollama an explicitly selected Compose profile and remove it as a startup dependency of API and worker services.
  - Do not silently fall back between providers.
- Consequences: OpenAI can be reached by authorized API and worker operations without starting Ollama. Local Ollama remains available only when explicitly selected. Network access alone does not grant application-level authorization.
- Limits: Real provider availability, credential validity, provider billing, and end-to-end content handling still require live acceptance.
