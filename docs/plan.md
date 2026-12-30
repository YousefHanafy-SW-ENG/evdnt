# evdnt v1 build plan

Dec 20, 2026 · @Yousef

## Overview

evdnt is a free, open-source CLI and web dashboard. You run `evdnt` when you finish work, and it turns that day’s AI coding sessions and git commits into a work log: what you did per project, plus a resume bullet and an interview story for each real piece of work. Daily entries roll up into weekly, monthly and yearly reports.

Principles:

- **Run daily, by hand.** No hooks, no background process, nothing that can slow Claude Code down. One command at the end of the day, and it catches up on missed days.
- **Local-first.** Data lives in a SQLite file on your machine, and the dashboard only answers on that machine.
- **Raw data stays raw.** Captured sessions are never edited; entries and reports are. Anything can be regenerated.
- **Private by default.** Secrets are redacted before anything is stored. Nothing is ever sent to you.
- **Free, MIT license.** No paid tier in v1.

## How it works

```text
LAPTOP
  AI tool sessions + your git commits
    -> evdnt  (capture, redact, summarize, merge; once a day)
         uses your Claude Code, Codex or Gemini CLI to write the text
    -> DATABASE  (one SQLite file)

DASHBOARD
  DATABASE -> local server on localhost:4000   -> browser
```

The CLI does all the capture and AI work on your laptop. The dashboard reads and edits the same database.

## Daily flow

`evdnt` runs straight through with no questions, then opens the dashboard. Only the very first run asks how far back to go. Run it at least every few weeks, because Claude Code deletes old sessions: after 30 days by default, or after `cleanupPeriodDays` in its settings.

1. **Pick the window.** Read `last_run_at` for each session folder on this laptop. Process every day from that day up to today, plus any day marked unfinished. Before the first of those days, there is the past: up to 365 days that are covered once, see “The past year”. A session folder that is added later starts with its last 7 days. `--days N` covers the last N days, today included, and moves `last_run_at` only if that leaves no gap.
2. **Find sessions.** Ask every detected source (Claude Code, Codex CLI, Gemini CLI, Cursor) for its sessions. For Claude Code, read transcripts in `~/.claude/projects/*/*.jsonl` (skip `subagents/`) whose messages fall in the window. Group them by working directory (`cwd`).
3. **Extract useful text.** Keep the user’s prompts, Claude’s text replies, files touched and commands run. Drop tool outputs, file contents and logs.
4. **Redact.** Remove API keys, tokens, JWTs, private keys, `.env` values, emails and phone numbers.
5. **Add git.** For each `cwd` that is a git repo, read the user’s commits in the window: message, files changed, insertions, deletions. The user’s commits are those by `git config user.email` or by an address in `emails` in `config.json`. The repos are the ones worked in during the window.
6. **Summarize with AI.** Skip hidden projects and every project day that did not change since it was last saved. When a day got new work, summarize that whole day again. One call per project per day returns structured JSON: a day summary plus a list of work items (title, type, problem, what I did, result, interview story, the interview question it answers best, resume bullet, tech, skills).
7. **Merge.** If the project has entries from the last 30 days, one more call compares all the new entries of that project day with them. An entry that continues another one updates it, with a text that combines both in the order of their dates, so no day’s story is lost. This also works when the day is older than the entry, as it is while going back in time.
8. **Save** each project day in one transaction: sessions, commits, the day entry and work items. After the last of the new days, and before any older ones, set `last_run_at`.
9. **Finish.** Build the reports of the last finished week, month and year if they are missing, one AI call each. A failed report is tried again on the next run. A period with days that still wait for their text comes after them. Print one line per work item and open the dashboard.

**The past year**

The first run covers the last 365 days, once. Afterwards plain `evdnt` only covers what is new.

- **Every session that is left.** evdnt never assumes 30 days. Each project day with a session gets full entries, as on any other day.
- **Commits for the rest.** Days without a session, older than the newest week, have only their commits. These are written per project and month, one AI call each, from every repo evdnt knows. A month without the user’s commits is skipped. The entries get their dates from their commits, have an empty interview story and question, and never guess reasons or results. They are marked with `from_commits`, the dashboard says so, and they are never merged with entries from sessions.
- **Newest first.** The new days come first (in the first run, the newest week), oldest to newest. Then evdnt goes back in time, day by day. The dashboard opens after the new days; without any, after the first week of older work. The run goes on in the same process, and Ctrl+C stops both.
- **Nothing gets lost.** Before the older days are written, their redacted sessions are saved and marked unfinished, so Claude Code can delete them. After Ctrl+C, a usage limit or a closed laptop, the next run writes its new days, then continues.
- **Saved days are never redone,** and entries the user starred, edited, hid or used in an interview stay exactly as they are: older work is not merged into them.
- **Remembered in `meta`.** `history` holds the first and last of these days, and whether they are done. `evdnt --days 365` goes back further later, without a question.

Rules for days:

- **A day follows the laptop’s local time zone,** from midnight to midnight.
- **A failed day is retried.** If the AI fails, replies twice with bad JSON, or hits a usage limit, evdnt saves the stats, marks that project day as unfinished in `meta`, says why in one line, and writes the text on the next run. The other days are still saved. Text from an earlier run stays until the new text is ready. After a usage limit or a missing sign-in, the run makes no more AI calls.
- **Never half a day.** A project day is saved completely or not at all, also after Ctrl+C.
- **A redone day replaces its entries,** except the ones you starred, edited, hid or used in an interview, and the ones that later days continued. Those stay and can be updated by the merge, but never in a field listed in `edited_fields`. A hidden entry is never merged with new work, which would be hidden too.
- **A session that moves to another project** takes its text along, but entries you starred, edited, hid or used in an interview stay exactly as they are.
- **A redone day does not merge twice.** Before a merge, evdnt keeps the older entry’s text in `meta`, and starts from it when the same day is summarized again.
- **One run at a time.** A second `evdnt` on the same laptop stops with a clear message.
- **Skipped sources are read again.** If a session file or repo could not be read, `last_run_at` does not move.

Decisions for v1:

- **No working hours.** v1 does not show them.
- **Sessions started in the home folder.** Such a session belongs to the repo whose files it changed, if there is exactly one. Otherwise it goes to a project called “Other”. This is decided for each day of the session. Built in step 6.
- **Very long days.** A project day over 200 KB of extract is split by time into parts, each part is summarized, then the parts are joined. Smaller days use one AI call. Built in step 5.
- **Commits.** Step 6 redacts commit messages before saving, and treats commits in the same project with the same author time and first line as one commit, so a rebase does not count twice.
- **Hidden projects.** Nothing is saved or sent to the AI for a hidden project.

## Multiple accounts

All accounts and AI tools land in one timeline. evdnt reads session folders, not accounts, so it never needs access to any of them.

| Your setup | What evdnt does |
| --- | --- |
| Two accounts, same folder (you log out and in) | Works with no setup; both already write to `~/.claude` |
| Two accounts, separate folders (`CLAUDE_CONFIG_DIR`) | Add each folder once, with a label such as `personal` or `work` |
| Different AI tools | Each tool is its own source, added in step 13 |

The folder list lives in `~/.evdnt/config.json`:

```json
{
  "sources": [
    { "tool": "claude_code", "label": "personal", "path": "~/.claude" },
    { "tool": "claude_code", "label": "work", "path": "~/.claude-work" }
  ],
  "emails": ["me@example.com"]
}
```

Both lists are optional, and step 6 reads them if the file exists. Without `sources`, evdnt reads `~/.claude` with the label `personal`. Each laptop gets a name of its own in `~/.evdnt/machine`, because the computer’s network name can change.

Rules:

- **One project everywhere.** Projects match by git remote, so the same repo is one project on any account. Folders without a remote match by path.
- **A new address is not a new project.** When a folder gets its first remote, or its address changes, its project stays and gets the new address, if the folder still has a commit that was saved for that project. A folder that now holds another repo is a new project. Two projects that turn out to be one repo are joined: the older one gets everything, and a commit that both have is kept once.
- **One work item.** Work on the same feature from two accounts merges into one entry.
- **No duplicates.** A session is saved once per tool and session id, even if two folders share history through a symlink.
- **Separate progress.** Each folder keeps its own last run time, so a new folder never skips sessions.
- **Label kept.** Every session stores its account label, so the dashboard can filter by account.

## Commands

| Command | What it does |
| --- | --- |
| `evdnt` | Everything, every day: catches up since the last run, saves, and opens the dashboard |
| `evdnt doctor` | Only when something breaks: finds the problem and says how to fix it |

`evdnt --help` shows only these two. A few extras for power users appear in `evdnt --help --all`:

- `evdnt --days 365` goes back a fixed number of days, and goes over them again (unchanged days are skipped); `evdnt --no-open` skips the browser.
- `evdnt folder <path> <label>` adds another session folder.
- `evdnt email <address>` adds another email you commit with, such as GitHub’s private noreply address. Built in step 7.
- `evdnt report week|month|year [date]` prints a report as markdown, and writes it first if there is none. `date` is any day in an older period.
- `evdnt export` and `evdnt import <file>` move all data as JSON.

Hiding a project, renaming it and editing entries happen in the dashboard, not in commands.

**The first run**

There is no setup command. `npx evdnt` works on a clean machine:

1. Finds the session folders of every supported AI tool on the laptop (for Claude Code, `~/.claude` and `CLAUDE_CONFIG_DIR` if set) and creates the local database.
2. Picks the first installed AI tool to write the summaries: Claude Code, then Codex CLI, then Gemini CLI. With none of them, it saves stats only and says how to add an AI. It never uses an API key it was not given for evdnt.
3. Shows what it found and which AI will read it: the projects, the oldest session, and for each choice the project days, the months with only commits, the number of AI calls and the rough time. The choices are the full year (Enter), the last 30 days and the last 7 days. This is the only question, and it appears once. A log from before this question gets it once too, for its missing days only. `--yes` takes the full year; `--days N` in a first run replaces the choices.
4. Covers the newest week and opens the dashboard.
5. Goes back in time while the dashboard is open, see “The past year”.

Config lives in `~/.evdnt/config.json` and `EVDNT_AI` overrides the AI in it. `EVDNT_HOME` uses another folder instead of `~/.evdnt`, for tests and for trying things out.

## Data model

Seven tables, one Drizzle schema for one local SQLite file. Ids are UUIDv7 strings generated in code.

| Table | Key columns | Notes |
| --- | --- | --- |
| `projects` | id, name, repo\_key, client, hidden, created\_at | One per repo; repo\_key = git remote, or the folder path if there is none; name editable |
| `sessions` | id, project\_id, source (claude\_code, codex, gemini\_cli, cursor), external\_id, account, machine, started\_at, ended\_at, prompt\_count, extract\_text | Redacted extract only, as JSON with one part per day, because a session can last several days; `external_id` makes re-runs safe |
| `commits` | id, project\_id, sha, committed\_at, message, files\_changed, insertions, deletions | Unique on project + sha |
| `days` | id, date, project\_id, summary\_md, created\_at | One row per date and project; the Timeline joins them |
| `work_items` | id, project\_id, day\_id, title, type, problem, what\_i\_did, result, interview\_story, interview\_question, resume\_bullet, tech (JSON), skills (JSON), star, used\_in\_interview, hidden, from\_commits, edited\_fields (JSON), first\_date, last\_date, updated\_at | The career layer; multi-day work updates `last_date`; fields you edited by hand are listed in edited\_fields and never overwritten |
| `reports` | id, period (week, month, year), period\_start, headline, highlights, learned, next, source\_hash, edited, settled, created\_at | The markdown is made from the parts. `source_hash` shows whether there is new work; `edited` stops regeneration overwriting your changes; `settled` means that the period is over and its last version is written |
| `meta` | key, value | `last_run_at` per laptop and session folder; how far back the log goes on this laptop, and whether that is done; the project of each repo folder, and the older addresses of a project; for each project day, a hash of the saved work and an `unfinished` mark; the text of an entry before its last merge; which process is writing older days right now, for the “Adding older months” line |

Rule: `sessions` and `commits` are never edited by hand. If you continue an old session, evdnt captures it again and refreshes that day. `days`, `work_items` and `reports` are editable in the dashboard.

## AI

evdnt works with any mix of AI tools and never pays for AI. It **reads** sessions from every tool it finds (Claude Code, Codex CLI, Antigravity, Gemini CLI, Cursor) into one timeline, and one of the providers below **writes** the summaries. It picks the first one installed, in table order (installed is enough, so the transcripts never move to another company's AI because a check was slow or unclear); `config.json` or `EVDNT_AI` can change that. Every provider sits behind one interface: `summarize(input) → JSON`.

| Provider | How | Default? |
| --- | --- | --- |
| Claude Code | `claude -p` with JSON output, input piped on stdin; uses the person’s existing plan | First choice, when `claude` is installed |
| Codex CLI | `codex exec` --ephemeral with --output-schema, input piped on stdin; saves no session file; uses the person’s existing plan | Second, when `codex` is installed |
| Antigravity | `agy` with stream-json input and output, every agent tool denied, input piped on stdin; uses the person’s existing login | Third, when `agy` is installed |
| Gemini CLI | `gemini -p` with --output-format json, input piped on stdin; uses the person’s existing login | Fourth, when `gemini` is installed |
| API key | Anthropic, OpenAI or Gemini SDK with a small model; key stored in config | Only when a key is given to evdnt |
| Ollama | Local model over `localhost:11434`; fully offline | Only when chosen |
| None | Stats-only entries: projects, commits, prompt counts, no text | Fallback |

**Supported and experimental tools**

v1 launches with **Claude Code supported**. Codex CLI, Antigravity, Gemini CLI and Cursor ship as **experimental**, for reading sessions and for writing summaries. Codex CLI and Antigravity came in PR #1; Antigravity sits alongside Gemini CLI, not instead of it.

Antigravity sessions are read from `~/.gemini/antigravity-cli` and `~/.gemini/antigravity` (`brain/<id>/.system_generated/logs/transcript.jsonl`), with the project folder from `conversation_summaries.db`, opened read-only.

- When evdnt finds an experimental tool, it says so in one line, with a link to report problems.
- If reading one fails, or finds session files but no usable sessions, evdnt says that plainly, skips the tool and finishes the rest. It never fails silently.
- `evdnt doctor` and the README show the status of each tool.
- A tool becomes supported after it has run on real sessions from that tool and a redacted sample is in the tests.

**Where Codex CLI and Gemini CLI save sessions**

Taken from the [Codex](https://github.com/openai/codex) and [Gemini CLI](https://github.com/google-gemini/gemini-cli) source and from sample sessions made with Codex 0.180.0 and Gemini CLI 0.74.1 on 23 December 2026. Both write one JSON record per line.

| What evdnt needs | Codex CLI | Gemini CLI |
| --- | --- | --- |
| Files | `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` (or under `CODEX_HOME`) | `~/.gemini/tmp/<project>/chats/session-*.jsonl` |
| Project folder | `payload.cwd` in the first line, `session_meta` | The path in `~/.gemini/tmp/<project>/.project_root` |
| Session id | `payload.id` in `session_meta` | `sessionId` in the first line |
| User prompts | `event_msg` with `item_completed`, item type `UserMessage` | `type: "user"` |
| AI replies | Same, item type `AgentMessage` | `type: "gemini"`, text in `content` |
| Commands run | Same, item type `CommandExecution` | `toolCalls` named `run_shell_command` |
| Files touched | Same, item type `FileChange`; paths are the keys of `changes` | `toolCalls` named `write_file` or `replace` |
| Skip | `developer` messages, `<environment_context>`, sub-agent sessions | `<session_context>`, `kind: "subagent"` |
| Deleted after | No automatic cleanup seen in the code | 30 days by default |

- **Codex has two formats.** `history_mode: "paginated"` is in the table. Older sessions, with `legacy` or no value, use `event_msg` records named `user_message`, `agent_message` and `patch_apply_end`, and `function_call` for commands.
- **Codex may compress files.** An option that is off by default turns files older than 7 days into `.jsonl.zst`. Report these as skipped until evdnt can read them.
- **Gemini repeats records.** The same message `id` appears again as it is updated, so keep the last one. `$rewindTo` removes that message and everything after it; `$set` updates session details and can replace the whole message list.

**Prompts** live as versioned files in `packages/core/prompts/`:

- `day.md`: input = one project’s redacted extract + commits for one day; output = JSON `{ summary, items: [{ title, type, problem, what_i_did, result, interview_story, interview_question, resume_bullet, tech[], skills[] }] }`.
- `merge.md`: input = all new items of one project day + the project’s items from the last 30 days; output = JSON `{ matches: [{ existing, new[], combined }] }`, where `combined` is a full item that keeps the story of all days. The existing items can be older or newer than the day.
- `commits.md`: input = one project’s commit messages of one month, with numbers and dates + the entries the log has for that month; output = JSON `{ items: [{ commits[], … }] }` without an interview story or question.
- `report.md`, for a week, month or year: input = the saved day summaries and entries, never sessions and nothing hidden; output = JSON with a headline, up to 5 highlights that each name an entry id, what I learned, and a suggestion for next time. Code checks the ids, refuses numbers that are not in the input, counts the totals, and makes the markdown.

**Rules in every prompt:** first person, plain words, no code, no secrets, never invent numbers, skip trivial work. Validate every JSON reply with Zod; on a bad reply, retry once, then save a stats-only entry and mark the day unfinished.

Numbers (time, commit counts, prompt counts) are computed in code, never by the AI.

**evdnt must not log itself.** `claude -p`, `codex exec` and `gemini -p` can save their own session files, so evdnt always runs them from `~/.evdnt/ai` and ignores sessions from that folder.

## Web dashboard

A React + Vite + Tailwind single-page app, served by the same Fastify server that exposes a small JSON API. Built into the npm package, so `evdnt` opens it with no extra install.

The chosen design is **Modern**, in dark and light. The screens and both logos (evdnt-logo-transparent for light, evdnt-logo-transparent-dark for dark) are in `docs/design`; read `docs/design/README.md` first.

**UI libraries**

| Library | Used for |
| --- | --- |
| shadcn/ui (on Radix) | Buttons, switches, dialogs, segmented filters, the More sheet on phones |
| cmdk (shadcn Command) | Search and the ⌘K menu |
| Lucide | Icons |
| Motion | Small transitions, off when the system asks for reduced motion |
| Sonner | “Copied” and “Saved” messages |

The charts on Stats and Projects are plain CSS, without a chart library: they are only bars and a grid, and each has a text version for screen readers.

**Theme:** dark, light or system, switched from the sidebar and remembered in the browser. All colors are CSS variables, so components never hard-code one.

**Phones** (820 px and narrower), from the same design:

- The sidebar becomes a top bar (logo, theme, search) and a bottom tab bar: Timeline, Interview, Bullets, Reports, More. More opens a sheet with Projects and Stats.
- A work item opens full screen with a back button; Copy bullet and Edit stay pinned at the bottom.
- Interview prep shows the question card first and the list of questions under it.
- Resume bullets keeps a pinned copy button above the tabs.
- Every button is at least 44 px tall.

**Screens (v1)**

- **Today / Timeline:** a list of days, newest first; each day shows its summary and work items; filter by project; a clicked item opens beside the list.
  - **Months:** it shows one month at a time. The month heading is a menu with every month that has work and its number of entries, grouped by year, with arrows next to it. The end of a month links to the one before it. A log of one month has neither.
  - **Entries from commits** come after the days, under “Earlier in September, from commits”, because they are written from a whole month and have no exact day.
  - **Older months on their way:** while a run goes back in time, Timeline and Projects show “Adding older months” and refresh by themselves when new entries arrive. The line goes away when the run ends or is stopped.
- **Work item (beside the Timeline, its own page on phones):** problem, what I did, result, interview story, resume bullet, tech and skills; edit any field by hand; toggles for Star story and Used in interview; hide.
- **Projects:** each project with all its work: total entries, first and last month, and one bar for each of the last 12 months, up to the last month with work in the log. A bar opens that month on the Timeline, filtered to the project. Also the latest entry; rename, set client, hide. This replaces the bars per week in the design, which only showed the current month.
- **Interview prep:** starred stories, each beside the interview question it answers; filter by skill; mark as used.
- **Resume bullets:** tick bullets and a CV section builds itself beside the list; filter by project; copy the section.
- **Reports:** week, month and year rollups; generate, edit, regenerate, copy as markdown. Weeks start on Sunday. The current period can be generated any time and shows that it is still in progress; after it ends, `evdnt` writes it once more. When there is new work since, the page offers Regenerate. The server writes a report in the background and shares the run lock with `evdnt`.
- **Stats:** active days heatmap, items per project, items by type, top tech, and the busiest weekday once the log covers two weeks.

**Search** (⌘K) is on every screen and finds work items, projects and screens through `GET /search?q=`.

**API (Fastify, `/api`)**

- `GET /days` (one month; entries from commits are in `fromCommits`, apart from the days), `GET /days/:date`
- `GET /items` (filters: project, tech, skill, star), `GET /items/:id`, `PATCH /items/:id`
- Entries have no commit count, although the design shows one: evdnt does not know which commit belongs to which entry. Commits are counted per project and day.
- `GET /projects`, `PATCH /projects/:id`
- `GET /reports?period=&date=`, `POST /reports/:period/generate`, `PATCH /reports/:id`
- `GET /stats`
- `GET /search?q=`, `GET /status` (last run, for the sidebar; whether older months are being added, and a `revision` that changes with the log)
- `GET /items?hidden=true` and `GET /projects?hidden=true` list what is hidden, to unhide it

## Running it

evdnt runs on your computer only. `evdnt` saves to `~/.evdnt/evdnt.db` and opens the dashboard on localhost. There is nothing to set up, and nothing to host.

Rules the server follows:

- It listens on 127.0.0.1 only, so no other device can reach it.
- It accepts only this computer as `Host`, and only its own address as `Origin`, so no website can read or change the log through the browser.
- Every page sends `noindex` and strict security headers.

Also:

- Migrations run automatically on start; nobody runs SQL.
- `evdnt doctor` explains any setup problem in plain words.

## Repo and stack

One TypeScript monorepo with pnpm workspaces, published to npm as a single `evdnt` package.

```
evdnt/
  packages/
    core/      schema (Drizzle), db client, capture, redact, git, AI, merge, reports
      prompts/ day.md, merge.md, commits.md, report.md
    cli/       commander: evdnt (default), doctor; extras: folder, report, export, import
    server/    Fastify API + serves the built web app, on this computer only
    web/       React + Vite + Tailwind dashboard
  README.md
  LICENSE      MIT
```

| Layer | Choice |
| --- | --- |
| Language | TypeScript, Node 22.15+ (for `node:sqlite` and zstd) |
| CLI | commander |
| Database | Drizzle ORM + @libsql/client (local file) |
| Validation | Zod |
| Server | Fastify + @fastify/static |
| Web | React, Vite, Tailwind, TanStack Query, React Router |
| Tests | Vitest, with fixture transcripts in `packages/core/test/fixtures` |
| Build | tsup for core, cli and server; Vite for web |

## Build steps

Fourteen steps, each small enough for one Claude Code session. This file is `docs/plan.md`, so every session can read it. Start each step in a fresh session, review the diff, run the check, then commit.

**1. Scaffold the monorepo**

```text
Read docs/plan.md. Scaffold the evdnt monorepo exactly as in "Repo and stack": pnpm workspaces with packages core, cli, server and web, TypeScript strict, tsup builds, Vitest, MIT license. Add a CLAUDE.md that summarizes the plan, the stack, the rules (local-first, no secrets stored, numbers computed in code) and how to run tests. Add a cli entry so `pnpm evdnt --help` prints the two main commands from the plan, and `--help --all` adds the extras, with stub handlers.
```

Check: `pnpm build` passes and `pnpm evdnt --help` lists exactly two commands.

**2. Database**

```text
Read CLAUDE.md and the "Data model" section of docs/plan.md. In packages/core, add the Drizzle schema for all seven tables, a db client using @libsql/client for the file ~/.evdnt/evdnt.db, and automatic migrations on open. Add UUIDv7 ids. Write tests that open a temp database, insert and read each table.
```

Check: tests pass; `~/.evdnt/evdnt.db` is created on first open.

**3. Session capture**

```text
Read CLAUDE.md. In packages/core/capture, read Claude Code transcripts from ~/.claude/projects/*/*.jsonl (skip subagents). For a date window, return sessions grouped by cwd, each with: external id, start and end time, prompt count, and an extract that keeps only user prompts (string content), assistant text blocks, files touched and commands run. Drop tool outputs and file contents. Put this behind a SessionSource interface (detect, listSessions, extract) so other tools can be added in step 13. Follow "Multiple accounts" in docs/plan.md: read a list of labelled session folders, not one fixed path, and never return the same session id twice. Return a known session again if it has new messages. Ignore sessions whose cwd is ~/.evdnt/ai. Add 2-3 small fixture transcripts and tests.
```

Check: tests pass, and a quick script prints today’s real sessions from your Mac.

**4. Redaction and git**

```text
Read CLAUDE.md. Add packages/core/redact with patterns for API keys, bearer tokens, JWTs, private keys, .env style KEY=value secrets, emails and phone numbers, plus tests. Add packages/core/git that, for a folder and a date window, returns the user's commits (author = git config user.email): sha, time, message, files changed, insertions, deletions. Skip folders that aren't git repos.
```

Check: redaction tests catch every pattern; git returns your real commits for a repo you worked in today.

**5. AI layer**

```text
Read CLAUDE.md and the "AI" section of docs/plan.md. Add packages/core/ai with a provider interface summarize(prompt, input) returning validated JSON. Implement the Claude Code provider using `claude -p` with --output-format json and the input on stdin, always run from ~/.evdnt/ai so evdnt never logs its own calls. Write prompts/day.md exactly as specified, a Zod schema for its output, and retry-once-then-fallback logic. Test with a mocked provider.
```

Check: running the day prompt on one real project extract returns valid items.

**6. The evdnt command**

```text
Read CLAUDE.md and "Daily flow" in docs/plan.md. Implement plain `evdnt` (the default command) and `--days N` end to end: window from last_run_at per laptop and session folder, capture, redact, git, one AI call per changed project day, merge with recent items via prompts/merge.md, save each project day in one transaction, update last_run_at, print one line per item, and show short progress. Read "emails" from config.json if it exists. Follow every rule in "Rules for days". Opening the dashboard comes in step 8. Re-running the same day must not create duplicates, and a field listed in edited_fields must never be overwritten.
```

Check: run it twice; the second run makes no AI calls for finished days and changes no entries. Inspect rows with `pnpm drizzle-kit studio`.

**7. First run, config and doctor**

```text
Read CLAUDE.md and "The first run" in docs/plan.md. When ~/.evdnt/config.json does not exist, make plain `evdnt` do the first run exactly as described: detect everything, one question about how far back to go, no other questions. Save to config.json; env vars override it. Add `evdnt folder <path> <label>`. Add `evdnt email <address>`, which saves to an `emails` list in config.json, show it in `--help --all`, and pass that list to readCommits as the extra emails. When a run finds recent commits by someone with the user's git name but an email that is not listed, plain `evdnt` prints one line about it with the exact command to add that email, such as `evdnt email <address>`, so nobody has to run doctor to find out. `evdnt doctor` reports it too. Never add an email by name alone, because a colleague can have the same name. Implement `evdnt doctor` checking config, database connection, AI provider, and the Claude Code sessions folder, with plain-language fixes.
```

Check: move `~/.evdnt` aside, run `evdnt`, press Enter once, and the dashboard opens after your newest week while the past year continues. Then `doctor` shows all green.

**8. Server and API**

```text
Read CLAUDE.md and "Web dashboard" (API part). In packages/server, build the Fastify API listed in the plan using the core db. Serve the built web app as static files. Listen on 127.0.0.1 only, following every rule in "Running it", with a test for each rule. After saving, make `evdnt` start it on port 4000 and open the browser, keep running until Ctrl+C, and reuse the server if one is already running.
```

Check: `curl localhost:4000/api/days` returns your days as JSON.

**9. Web: timeline and work items**

```text
Read CLAUDE.md and "Web dashboard". In packages/web, set up React + Vite + Tailwind + TanStack Query + React Router. Add shadcn/ui, Lucide, Motion and Sonner, and a dark/light/system theme built on CSS variables with a sidebar toggle remembered in localStorage. Build the Timeline screen (days newest first, each day's items listed under it with their project color) with a project filter, the work item opening beside the list (its own page on phones), and inline editing of every text field, Star story and Used in interview toggles, and hide. Follow the chosen design in docs/design, and the "Phones" rules in docs/plan.md, including the bottom tab bar.
```

Check: edit an item in the browser, refresh, and the change is still there.

**10. Web: projects, interview prep, bullets, stats**

```text
Read CLAUDE.md. Add search with ⌘K, and the Projects, Interview prep (each starred story beside its interview_question, filter by skill, mark as used), Resume bullets (filterable list with copy-all) and Stats (active-days heatmap, items per project, items by type, top tech) screens. Follow the chosen design in docs/design, including its navigation.
```

Check: every screen works on your phone browser too.

**11. Reports**

```text
Read CLAUDE.md and the report prompts in docs/plan.md. Add week, month and year rollups built from day summaries and work items (never from raw sessions). Make `evdnt` build a report by itself when its period has ended, add the extra command `evdnt report week|month|year`, and build the Reports screen with generate, edit and regenerate. An edited report is never overwritten without confirmation.
```

Check: generate this month’s report from the CLI and see it in the dashboard.

**12. More providers and data tools**

```text
Read CLAUDE.md. Add AI providers for Codex CLI and Gemini CLI (check each tool's current docs for its non-interactive mode and JSON output; do not guess), an API key (Anthropic, OpenAI, Gemini), Ollama, and none (stats-only). Pick the default in the order of the provider table. Mark Codex CLI and Gemini CLI as experimental, following "Supported and experimental tools" in docs/plan.md. Run every provider through the same tests with the same sample day. Implement `evdnt export` and `evdnt import <file>` (JSON, all tables).
```

Check: set `EVDNT_AI` to `none` and `evdnt` still saves stats-only entries; export then import into a fresh database matches. If you have Codex, set it to `codex` and check that it writes a valid day.

**13. More session sources**

```text
Read CLAUDE.md and the SessionSource interface in packages/core/capture. Add sources for Codex CLI, Gemini CLI and Cursor, one at a time in that order. Before writing each one, for Codex and Gemini CLI follow "Where Codex CLI and Gemini CLI save sessions" in docs/plan.md, use the samples codex-session.jsonl and gemini-session.jsonl in packages/core/test/fixtures, and check the current source in case the format changed. For Cursor, check current docs and inspect real session files if this machine has any; do not guess. Mark all three as experimental, following "Supported and experimental tools" in docs/plan.md. Open Cursor's local database read-only. Each source returns the same session shape as Claude Code and goes through the same redaction. A source that is missing or fails to parse is skipped with a warning and never stops `evdnt`. Show detected sources in `evdnt doctor`. Add redacted fixtures and tests per source.
```

Check: `evdnt doctor` lists each tool as supported or experimental, and a broken Codex session file gives a clear message while the Claude Code work is still saved.

**14. Launch**

The first launch is from the GitHub repo: people clone and build it, as in the README. The npm package below comes later.

```text
Read CLAUDE.md. Write the README: one-line pitch, demo GIF placeholder, 30-second quick start, privacy section, supported and experimental tools with how to report a problem, roadmap, contributing guide. Make `npx evdnt` work from the published package, add a GitHub Actions workflow for tests and npm publish on tag.
```

Check: on a clean machine, `npx evdnt` and one Enter ends with a filled dashboard open in the browser.

## After v1

Only after you’ve used v1 daily for a few weeks and people are installing it:

- “Edit with AI” on any item or report (“make it client-friendly”).
- Attachments: screenshots and GIFs on work items.
- Wrapped: a shareable yearly recap as image cards.
- Generators from the log: a tailored resume, cover letter or interview prep sheet from a job description.
- Optional Notion sync for people who live in Notion.
- GitHub API integration: PR status, reviews and merges next to work items.
