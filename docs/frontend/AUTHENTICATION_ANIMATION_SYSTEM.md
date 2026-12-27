# Authentication Animation System

> Historical architecture visualization. The December 27 single-column redesign no longer renders the decorative network or its motion control on either authentication interface. Theme selection, bounded transitions and reduced-motion handling remain.

The diagram uses native SVG and CSS animations. It does not depend on a motion library.

## Values

- Form and panel entrance: `320ms-380ms`.
- Button and link hover: approximately `140ms`.
- Input focus: approximately `150ms-180ms`.
- Data particle duration: `4.4s`.
- Node activation cycle: `6s`.
- Central hub pulse: `4.4s`.
- Easing: restrained cubic-bezier and ease-out variants.

## Controls

The pause control stops particles and decorative node/hub animations. Document visibility and `prefers-reduced-motion` pause or suppress decorative movement. Essential submit feedback remains visible.
