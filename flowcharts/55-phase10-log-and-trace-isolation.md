# Phase 10 log and trace isolation

See [Mermaid source](55-phase10-log-and-trace-isolation.mmd). Correlation-aware
logs and traces flow through the Collector. The Monitoring API applies the
requester's workspace boundary before returning records from Loki or Tempo.
