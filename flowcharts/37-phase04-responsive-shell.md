# Phase 04 responsive and accessible shell

The shared shell adapts navigation to viewport size while preserving keyboard
access, focus visibility and semantic theme tokens.

```mermaid
flowchart TD
  Viewport[Viewport and input mode] --> Breakpoint{Narrow viewport?}
  Breakpoint -->|No| Desktop[Persistent desktop sidebar]
  Desktop --> Collapse[Expanded or collapsed navigation]
  Breakpoint -->|Yes| Mobile[Compact header and navigation trigger]
  Mobile --> Drawer[Keyboard-accessible navigation drawer]
  Desktop --> Main[Responsive main content]
  Drawer --> Main
  Main --> Focus[Visible focus and skip-to-content path]
  Main --> Theme[Semantic light or dark tokens]
  Theme --> ReducedMotion[Respect reduced-motion preference]
```
