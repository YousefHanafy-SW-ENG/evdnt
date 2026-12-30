# evdnt

A free, open-source (MIT) CLI and web dashboard. Run `evdnt` at the end of the day and it turns that day's AI coding sessions and git commits into a work log: a summary per project, plus work items with a resume bullet and an interview story. Days roll up into weekly, monthly and yearly reports.

`docs/plan.md` is the source of truth. It has 14 build steps; do only the step you are asked for. The dashboard design is in `docs/design/v2` (read its `README.md` first); `docs/design` has the first version, still used for phone layouts.

## How it works

1. The CLI reads AI tool sessions (Claude Code first; Codex CLI and Antigravity are experimental, Gemini CLI and Cursor are planned) and git commits.
2. It extracts the useful text, redacts it, and asks the user's own AI CLI to summarize: one call per project per day. The first run goes back up to 365 days, newest first; months without sessions are written from commits, one call per project per month.
3. It merges and saves to SQLite (`~/.evdnt/evdnt.db`), then opens the dashboard on `localhost:4000`.

Main commands: `evdnt`, `evdnt doctor`. `evdnt --help` shows only these two; the extras (`--days`, `--no-open`, `folder`, `report`, `export`, `import`) appear with `--help --all`.

## Stack

TypeScript (strict), Node 22.15+, pnpm workspaces. Published to npm as the single package `evdnt`.

- `packages/core` (`@evdnt/core`): Drizzle schema, db client (@libsql/client), capture, redact, git, AI, merge, reports, `prompts/`. Zod for validation.
- `packages/cli` (`evdnt`): commander. Bundles the other packages.
- `packages/server` (`@evdnt/server`): Fastify API, serves the built web app, on 127.0.0.1 only. The API types for the web app are in `src/types.ts` (`@evdnt/server/types`).
- `packages/web` (`@evdnt/web`): React, Vite, Tailwind, TanStack Query, React Router. shadcn/ui components are in `src/components/ui`; colors are the CSS variables in `src/index.css`.

tsup builds core, cli and server; Vite builds web. Add each dependency in the step that first uses it.

## Rules

- **Local-first.** Data stays in a SQLite file on the user's machine, and the dashboard only answers on that machine. Nothing is ever sent to the evdnt authors.
- **No secrets stored.** Redact keys, tokens, JWTs, private keys, `.env` values, emails and phone numbers before anything is saved. Fixtures must be redacted too.
- **Numbers are computed in code,** never by the AI: time, commit counts, prompt counts. Prompts must never invent numbers.
- **Raw data stays raw.** Never edit `sessions` or `commits`. Never overwrite a field listed in `edited_fields`, or an edited report without confirmation.
- **Validate AI replies with Zod.** Retry once, then save a stats-only entry and mark the day unfinished.
- **evdnt never logs itself.** Run AI CLIs from `~/.evdnt/ai` and ignore sessions from that folder.
- **Run by hand.** No hooks and no background process.
- **Re-runs are safe.** The same day twice must not create duplicates. Days follow the laptop's local time zone.
- **Never fail silently.** An unreadable source is skipped with a clear message and the rest still finishes.

## Commands

```sh
pnpm install
pnpm build                 # all packages
pnpm typecheck             # all packages; run pnpm build first
pnpm test                  # all tests, once
pnpm test packages/cli     # one package
pnpm test:watch
pnpm evdnt --help          # runs the built CLI, so run pnpm build first
pnpm demo                  # dashboard with invented data in a temporary database; run pnpm build first
pnpm --filter @evdnt/web dev  # web app with live reload; needs `pnpm demo` running on port 4000
pnpm --filter @evdnt/core db:generate --name <change>  # after editing src/db/schema.ts; never edit a released migration
```

Tests use Vitest and live in `packages/*/test` or next to the source as `*.test.ts`. Fixture transcripts are in `packages/core/test/fixtures`.
