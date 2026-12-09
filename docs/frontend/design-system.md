# Dashboard design system

The active Phase 04 dashboard uses the Core brand and hexagon symbol. Shared colors live in `packages/ui/src/tokens.css`; the dashboard imports them through `globals.css`. Use semantic variables instead of raw colors in components. The default is charcoal dark; `.light` selects white surfaces. The sidebar, header, cards, inputs, borders, and navigation each have semantic tokens. Operational colors are reserved for success, warning, error, and information states.

The existing compact shell, shared tables, dialogs, and page components inherit these tokens. Keep text labels with status colors and visible focus outlines. Future pages should use the same page and feedback components and should not claim unavailable APIs work.
