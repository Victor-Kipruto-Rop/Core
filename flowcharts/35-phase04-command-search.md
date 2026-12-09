# Phase 04 command palette search

The command palette exposes permitted navigation and debounced resource
searches supported by real APIs, scoped to the current workspace.

```mermaid
flowchart TD
  Shortcut[Ctrl or Command plus K] --> Palette[Open accessible command palette]
  Palette --> Input[User enters search text]
  Input --> Debounce[Debounce input]
  Debounce --> Threshold{At least two characters?}
  Threshold -->|No| Modules[Show permitted navigation and actions]
  Threshold -->|Yes| Permissions[Check capability permissions]
  Permissions --> Queries[Start authorized workspace-scoped queries]
  Queries --> Cancel[Cancel obsolete requests]
  Queries --> Results[Render loading results or empty state]
  Results --> Select[Keyboard selects a result]
  Select --> Route[Navigate to resource or workspace]
```
