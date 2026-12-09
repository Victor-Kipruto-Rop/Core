# ADR-003: Frontend Workspace

- Status: Accepted for Phase 01
- Context: The dashboard and UI package need consistent Node and dependency management.
- Decision: Use pnpm workspaces, strict TypeScript, Next.js App Router, Tailwind and pnpm lockfile. Keep UI package boundaries minimal. Add shadcn/ui components when Phase 04 has a real component consumer; no unused component library is installed in Phase 01.
- Alternatives: npm workspaces; Nx/Turborepo.
- Consequences: Workspace-aware scripts remain simple and reproducible. The dashboard consumes the UI package's CSS design tokens, and Tailwind utilities reference those same variables.
- Constraints: Avoid framework infrastructure until demonstrated necessary.
