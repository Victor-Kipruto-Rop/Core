# Application startup lifecycle

```mermaid
flowchart TD
  Start([Process start]) --> Settings[Validate environment settings]
  Settings -->|Valid| Logging[Configure structured logging]
  Settings -->|Invalid| Fail([Fail startup])
  Logging --> Cors[Configure CORS]
  Cors --> Middleware[Install correlation middleware]
  Middleware --> Routes[Register health and version routes]
  Routes --> Running([Accept requests])
  Running --> Shutdown([Graceful shutdown])
```
