# Contributing

```sh
pnpm install && pnpm build
pnpm typecheck
pnpm test
pnpm demo    # the dashboard with invented data
```

[docs/plan.md](docs/plan.md) is the source of truth. Never put real session files, keys or client names in an issue, a test or a fixture.

## Add another AI tool

evdnt uses an AI tool in two separate ways. You can add one without the other. Today only Claude Code is connected, and it is created by name in a few places, so a new tool also has to be connected there.

### Reading its sessions

Implement `SessionSource` from `packages/core/src/capture/types.ts`:

- `detect()`: the configured folders that exist and hold sessions.
- `listSessions(window)`: every session with activity in the window, each once.
- `listDays(window)`: the same, split by local day.
- `extract(session)`: the prompts, replies, commands and names of changed files. Leave out tool output and file contents. Do not redact here: the run does that before anything is saved or sent.

Use `packages/core/src/capture/claude-code.ts` as the example, and export yours from `capture/index.ts`. The names `codex`, `gemini_cli` and `cursor` exist already; another name has to be added to `SessionInfo`, `config.ts` and `db/schema.ts`.

Then connect it where `ClaudeCodeSource` is created: `daily/run.ts`, `first-run.ts` and `doctor.ts`. `evdnt folder` in `config.ts` accepts only Claude Code folders today.

Tests, in the style of `packages/core/test/capture.test.ts`, with small invented files in `packages/core/test/fixtures`:

- only prompts, replies, commands and file names are kept
- a session over two days is split, and nothing is counted twice
- evdnt's own AI calls, which run in `~/.evdnt/ai`, are ignored
- a broken line or an unreadable file is reported, and the rest is still read

Fixtures for Codex CLI and Gemini CLI are there already. Their formats are described in the plan, under "Where Codex CLI and Gemini CLI save sessions".

### Writing the summaries

Implement `AiProvider` from `packages/core/src/ai/types.ts`:

- `name` and `calls`: the tool's name, and how often it was asked, retries included.
- `check()`: whether it is installed and signed in, without asking the AI anything.
- `summarize(prompt, input)`: send the instructions and the input, and return the checked reply. Use `askForJson` from `ai/summarize.ts`, which checks the JSON and retries once. When the tool cannot answer, throw an `AiError` inside it.
- `stop()`, optional: end the calls that are still busy.

Run the tool from `aiFolder()`, send the input on stdin, and turn its own tools off. Use the person's existing sign-in, never an API key they did not give to evdnt.

Use `packages/core/src/ai/claude-code.ts` as the example, and export yours from `ai/index.ts`. Then allow it in the `ai` setting in `config.ts`, and connect it where `ClaudeCodeProvider` is created: `run.ts`, `setup.ts`, `report.ts` and `dashboard.ts` in `packages/cli/src`.

Tests, in the style of `ClaudeCodeProvider` in `packages/core/test/ai.test.ts`, with a fake program instead of the real tool:

- it runs in `~/.evdnt/ai` and gets the input on stdin
- a bad reply is retried once, and two bad replies give `bad_reply`
- usage limit, not signed in, not installed and timeout each give their own failure
- `check()` gives the right status for each case
