# Design

**The current look is in [`v2/`](v2/README.md).** Use it first. The screens in this folder are the first version: keep them for the phone layout and for anything v2 does not show.

The first look for the evdnt dashboard, in dark and light, for desktop and phone.

- `screens/`: a picture of every screen. Match these.
- `source/`: the code of each screen, made in a design tool. Use it for exact colors (CSS variables on `.ev` and `.ev.light`), spacing, sizes, text and phone rules (`max-width: 820px`). Do not copy its structure: rebuild it with React, Tailwind and shadcn/ui.
- `evdnt-logo-transparent.svg` is for light mode, `evdnt-logo-transparent-dark.svg` for dark mode. Never redraw or recolor them.

All names, projects and numbers in the screens are sample data. The app shows real data from the API, and needs an empty state for a new user, a loading state and an error state on every screen.
