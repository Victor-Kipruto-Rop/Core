# Phase 04 capability-aware navigation

Navigation uses workspace permissions for visibility and the capability
registry for availability. The API independently authorizes every request.

```mermaid
flowchart TD
  Identity[Authenticated identity] --> Permissions[Workspace permission set]
  Permissions --> Registry[Capability and route registry]
  Registry --> Decision{Capability visible?}
  Decision -->|Permission granted| Navigation[Render available navigation item]
  Decision -->|No permission| Hidden[Hide protected navigation item]
  Registry --> Planned{Feature implemented?}
  Planned -->|Yes| Route[Enable supported route]
  Planned -->|No| Unavailable[Label as planned or unavailable]
  Navigation --> Request[User opens route]
  Route --> Request
  Request --> API[API independently enforces permission]
```
