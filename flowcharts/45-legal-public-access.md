# Public legal access

This diagram shows the current public status routes. It does not depict a
published Privacy Policy or Terms of Service.

```mermaid
flowchart LR
  Visitor[Visitor or signed-out user] --> Route[Next.js public legal route]
  Auth[Keycloak or dashboard auth footer] --> Route
  Route --> Overview[/legal/]
  Route --> Privacy[/privacy/]
  Route --> Terms[/terms/]
  Privacy --> Environment{Development?}
  Environment -->|Yes| Preview[Unpublished owner draft preview]
  Environment -->|No| Status[Unpublished status]
  Preview --> Gate
  Terms --> Status
  Overview --> Status
  Status --> Gate[No approved version or acceptance]
```
