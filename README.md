<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/design/evdnt-logo-transparent-dark.svg">
    <img src="docs/design/evdnt-logo-transparent.svg" alt="evdnt logo" width="72">
  </picture>
</p>

<h1 align="center">evdnt</h1>

<p align="center">
  Your AI coding sessions already know what you did today.<br>
  evdnt turns them into a work log, resume bullets and interview stories.
</p>

<p align="center">
  <a href="LICENSE">MIT</a> · Runs on your laptop · No account · Uses your own Claude Code, Codex CLI or Antigravity
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/timeline-dark.png">
    <img src="docs/images/timeline-light.png" alt="The evdnt timeline: a month of work as blocks by day and project, its numbers, and one entry open beside the list" width="900">
  </picture>
</p>

## Why

You fix a hard bug on Tuesday. Three months later someone asks, "Tell me about a hard bug you fixed", and you can't remember one.

The details were there: in your Claude Code sessions and your commits. But Claude Code deletes old sessions after about 30 days by default, and nobody rereads their commits.

evdnt saves the useful part while it still exists.

## Quick start

You need [Node.js](https://nodejs.org) 22.15 or newer, [pnpm](https://pnpm.io/installation) and at least one supported AI tool, installed and signed in: Claude Code, Codex CLI or Antigravity. See [Supported tools](#supported-tools).

```sh
git clone https://github.com/YousefHanafy-SW-ENG/evdnt.git
cd evdnt
pnpm install && pnpm build
pnpm evdnt
```

evdnt finds your sessions, tells you what it found and which AI will read which sessions, and waits. If you use more than one tool, it first asks once which one is your main AI, for reports. Press Enter to log the last 365 days, or choose the last 30 or 7 days. For each choice it shows how many AI calls it needs and about how long they take. A full year can take a while.

The newest days come first. When your newest week is ready, the dashboard opens and evdnt goes on with older days. You can stop with Ctrl+C; the next run continues.

Claude Code has usually deleted your older sessions already. evdnt fills those months from your git commits, in the projects it found sessions for. Those entries are shorter and have no interview story, because commits show what changed but not why.

After that, run it at the end of a work day. Missed a few days? The next run catches up, from the sessions that still exist and your commits.

To type just `evdnt` from any folder, add this line to your `~/.zshrc` or `~/.bashrc`, with the path to your clone:

```sh
alias evdnt='node ~/evdnt/packages/cli/dist/index.js'
```

## What you get

For each real piece of work, evdnt writes an entry like this one:

> **Cart total wrong after removing a coupon** · bookshop, bug fix
>
> **Problem:** The total kept the discount after a customer removed the coupon.
>
> **What I did:** I found that the total was saved once and never updated. I chose to work it out again on every cart change, instead of patching the coupon button, so other changes could not cause the same bug.
>
> **Result:** Customers see the right total after any change.
>
> **Resume bullet:** Fixed a checkout bug that showed customers the wrong total after they removed a coupon.

The dashboard puts those entries to work:

- **Timeline:** your month at a glance. One block per entry, stacked by day and colored by project, with a star on your best stories. Beside it, the numbers of the month: how many entries, work days in a row, the change from last month, and tech you used for the first time. Pick a project (or press 1 to 5) or a day to narrow it down, or press Replay month to watch it build day by day. Below are the newest days, with one entry open beside them. Edit any entry or move it to another project, and evdnt never overwrites your text.
- **Interview prep:** star your best entries. Then see the question, answer out loud within a minute, then check your story.
- **Resume bullets:** search your bullets, tick the ones that fit the job, and copy a finished section that pastes as a real list in Word and Google Docs.
- **Reports:** a week, month or year in one page, written when you ask for it, ready to copy as Markdown.
- **Projects and Your year:** how many entries each project has, your year month by month, and which tech you used most.

All numbers come from your log, never from the AI. The menu shows each AI tool you use and whether it is up to date or waiting, for example because it is signed out, and what to run to fix it. Press ⌘K (Ctrl+K) to search everything. The dashboard has a light and a dark theme, follows your system by default, and works on a phone-sized window.

<p align="center">
  <img src="docs/images/interview.png" alt="Interview prep: one question, a one-minute timer and the story hidden until you ask for it" width="440">
  <img src="docs/images/bullets.png" alt="Resume bullets: bullets to tick beside the CV section they build" width="440">
</p>

## Commands

| Command | What it does |
| --- | --- |
| `evdnt` | Catches up since the last run, saves, and opens the dashboard |
| `evdnt doctor` | Finds what is broken and says how to fix it |

That is all most people need. Without the alias, write `pnpm evdnt` inside the folder. `evdnt --help --all` shows the extras, such as adding another session folder or another commit email.

## Your privacy

Your sessions can hold client work, so here is exactly what happens:

- **Your log stays on your laptop,** in one file: `~/.evdnt/evdnt.db`. There is no evdnt server, no account and no tracking.
- **Each tool's text goes only to that tool's own AI,** on your own plan: your Claude Code sessions to Claude Code, your Codex CLI sessions to Codex CLI, your Antigravity sessions to Antigravity. Comparing new entries with older ones stays within one tool too. When a tool cannot write, for example because it is signed out, its sessions wait for the next run; evdnt never sends them to another AI.
- **The main AI is the one exception.** Reports, months written from commits, and days with only commits are written by the one AI you chose as your main AI. For reports it gets the entries of all your tools, never the sessions themselves. With one tool, that tool is the main AI.
- **Secrets are removed first:** API keys, tokens, passwords, emails and phone numbers. This works by pattern, so it catches the common ones but cannot promise to catch everything.
- **Tool output and file contents are left out.** evdnt keeps your prompts, the replies, file names, commands and commit messages. Anything you pasted into a prompt is part of that prompt.
- **The dashboard only answers your own laptop,** on `127.0.0.1`.
- **You can turn off any project.** Its entries are hidden, and evdnt no longer saves or sends the text of its sessions.

To delete your log, delete the `~/.evdnt` folder. The CV section you build in Resume bullets is remembered by your browser, not in that folder.

## How it works

```text
Sessions from Claude Code, Codex CLI and Antigravity + your git commits
  → keep the useful text, remove secrets
  → each tool's own AI writes the entries of its own sessions
  → saved in a local SQLite file, with the tool of each entry
  → dashboard on localhost, all your work in one log
```

- It runs only when you run it. No hooks and no background process.
- Numbers come from code, never from the AI.
- It counts toward the usage limits of each tool you use: usually one or two calls for each project and tool you worked with that day, and more for a very long day. The first run needs many more, and tells you about how many before it starts. A report is one more call, to your main AI.

## Supported tools

| Tool | Reads its sessions | Writes their entries | Status |
| --- | --- | --- | --- |
| Claude Code | `~/.claude` | with `claude` | Supported |
| Codex CLI | `~/.codex` | with `codex` | Experimental |
| Antigravity | `~/.gemini/antigravity-cli`, `~/.gemini/antigravity` | with `agy` | Experimental |
| Gemini CLI, Cursor | | | Planned |

- **Experimental** means it works on the sessions we have seen, but the tool can change its files at any time. evdnt says so when it uses one. Please [report problems](../../issues), without pasting real session files.
- **The main AI** writes reports, months from commits and days with only commits. With one tool, that is the one. With several, evdnt asks once and saves the answer as `ai` in `~/.evdnt/config.json`; `EVDNT_AI` (`claude_code`, `codex` or `antigravity`) wins over it. Without a terminal to ask in, evdnt writes the days and leaves reports and months for later, and says why.
- **A tool you start using later** is found by itself. If your `config.json` lists its own `sources`, evdnt asks once whether to add the new tool's folder, and remembers a no.
- `evdnt doctor` lists each tool it found: whether it reads its sessions, whether its AI can write, and which is the main AI.

## Good to know

- **Built and tested on macOS.** Linux and Windows have not been tested yet. If you try one, please [open an issue](../../issues).
- **Read what it writes.** The AI is told never to invent results, but you are the one in the interview.

## Try it with sample data

```sh
pnpm demo
```

Run this in your clone, after `pnpm build`. It opens the dashboard with invented projects. It never touches your own log or calls an AI.

## Contributing

Bug reports and pull requests are welcome. Please never paste real session files into an issue, because they can contain private code. Run `pnpm test` before you open a pull request. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to add another AI tool. The full plan is in [docs/plan.md](docs/plan.md).

## Thanks

Thanks to Omar Ashour ([@OmarAshour02](https://github.com/OmarAshour02)) for the Codex CLI and Antigravity support.

## License

[MIT](LICENSE) © Yousef Hanafy
