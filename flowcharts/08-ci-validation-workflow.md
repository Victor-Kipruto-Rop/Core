# CI validation workflow

```mermaid
flowchart LR
  PR[Pull request or push] --> Checkout[Checkout]
  Checkout --> Python[uv sync and Python checks]
  Checkout --> Frontend[pnpm install and frontend checks]
  Checkout --> Compose[Docker Compose validation]
  Checkout --> Security[Security workflow]
  Python --> Test[pytest]
  Python --> Lint[Ruff and Pyright]
  Frontend --> FTest[Vitest]
  Frontend --> FLint[ESLint and build]
  Compose --> Build[Application image build]
  Build --> ImageScan[Trivy critical vulnerability scan]
  Security --> Audit[Python and pnpm dependency audit]
  Security --> Secrets[Gitleaks secret scan]
```
