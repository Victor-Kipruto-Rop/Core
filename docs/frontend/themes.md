# Themes

`next-themes` in `AppProviders` persists the theme under its existing browser key. New users start in dark mode. The header toggles light and dark; the command palette offers light, dark, and system. The provider's inline initialization script applies stored or system preference before hydration. CSS defaults to dark before that script runs, preventing a light flash for new users. `GlobalToaster` reads the resolved theme.
