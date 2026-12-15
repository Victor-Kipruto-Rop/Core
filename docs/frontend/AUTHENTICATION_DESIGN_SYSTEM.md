# Authentication Design System

The authentication experience uses centralized semantic tokens in both Next.js and Keycloak.

## Core tokens

| Token          | Dark      | Light     |
| -------------- | --------- | --------- |
| Background     | `#09090b` | `#ffffff` |
| Visualization  | `#121214` | `#f4f4f5` |
| Surface        | `#18181b` | `#fafafa` |
| Border         | `#27272a` | `#e4e4e7` |
| Input border   | `#3f3f46` | `#d4d4d8` |
| Primary text   | `#fafafa` | `#09090b` |
| Secondary text | `#a1a1aa` | `#52525b` |
| Muted text     | `#8b8b94` | `#71717a` |
| Error          | `#fca5a5` | `#b91c1c` |

## Layout

- Dashboard and Keycloak authentication pages: one centered column at every
  viewport, with a full-width header.
- Logo and theme control align to opposite ends of the header; the form width
  is at most `400px`.
- Keycloak-hosted credential pages also use one centered column while
  retaining their provider-owned theme.
- Authentication headings, descriptions and recovery guidance are centered.
- Input and button height: `48px`.
- Corner radius: `7px`.
- Main heading: approximately `29px-34px`, weight `640`.
- Field and button text: `13px-14px`.
- Footer text: `11px-12px`.

## Theme

Dark is the default. System, dark and light preferences are persisted in the `core-theme` cookie and synchronized with Next.js. Initial theme selection occurs before page rendering where supported.
