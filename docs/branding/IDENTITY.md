# Core identity

## Approved identity

| Element | Approved value |
| --- | --- |
| Name | Core |
| Descriptor | The Unified Data Platform |
| Motto | From data to intelligence. |
| Product description | Core is a unified data platform that connects diverse data sources, orchestrates data pipelines, manages and transforms data, and powers intelligent applications through analytics and AI. |
| Marketing message | Connect your sources. Orchestrate your pipelines. Transform your data into actionable intelligence. |

These values are stored in the canonical
[`brand.json`](../../packages/shared/src/platform_shared/brand.json). Keep
sentences and capitalization consistent; technical identifiers are not
marketing copy and are governed separately in
[compatibility boundaries](COMPATIBILITY.md).

## Mark

The Core symbol uses an outlined outer hexagon with a solid centered hexagon.
Its geometry is specified in the shared manifest:

- View box: `0 0 100 100`
- Outer path: `M50 8 L87 29 V71 L50 92 L13 71 V29 Z`
- Inner path: `M50 30 L68 40 V60 L50 70 L32 60 V40 Z`
- Outer stroke width: `7`

Use the dashboard `BrandLogo`/`BrandWordmark` components for interface
rendering and the exported SVG/PNG files for static contexts. Do not copy path
data into another component, theme, or document. Light variants use the dark
foreground; dark variants use white. The Core mark is monochrome, with the
application palette reserved for interface states rather than the logo.

## Voice and claims

The descriptor and motto are identity copy. The marketing message describes
the product direction; it does not mean every connector, transformation,
analytics feature, or AI operation is currently available. User interfaces
must continue to disclose unavailable functionality and must not imply that
the sign-in illustration processes data.

Use `Core` in headings, labels, metadata, emails and display-name fields.
Avoid replacing stable realm, client, database, bucket, service, URL or
environment identifiers solely to make their spelling match the brand.
