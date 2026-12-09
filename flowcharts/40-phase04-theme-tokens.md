# Phase 04 theme token flow

The root theme preference resolves semantic light or dark tokens consumed by
shared components. Status remains identifiable without color alone.

```mermaid
flowchart TD
  ThemeProvider[Root theme provider] --> Preference[Read persisted theme preference]
  Preference --> Mode{Selected mode}
  Mode -->|Light| Light[Resolve light semantic variables]
  Mode -->|Dark| Dark[Resolve dark semantic variables]
  Mode -->|System| System[Resolve operating-system preference]
  System --> Light
  System --> Dark
  Light --> Components[Shared components consume semantic tokens]
  Dark --> Components
  Components --> Status[Use semantic status colors and text labels]
```
