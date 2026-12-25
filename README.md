# evdnt

A free, open-source CLI and web dashboard that turns each day's AI coding sessions and git commits into a work log.

In development. See [docs/plan.md](docs/plan.md).

```sh
pnpm install
pnpm build
pnpm evdnt
```

Everything stays on your computer: the log is one SQLite file, `~/.evdnt/evdnt.db`, and the dashboard only opens on that computer. To make a backup, copy that file while evdnt is closed.

MIT license.
