# Night shift

A list of jobs Claude builds while the person sleeps. Each job works in a copy. In the morning there's a page with what got done, what failed and what was left out.

## How it works

- `tool.mjs` keeps the list, runs one job at a time and writes the morning page.
- `lib/claude-run.mjs` asks the questions, writes the prompt and starts Claude Code.
- `lib/copies.mjs` makes the copy, saves the work, uploads the branch and brings work back.
- `lib/checks.mjs` holds the rules for each project, runs its checks and takes the pictures.
- `lib/programs.mjs` starts programs and ends everything they started.
- `lib/awake.ps1` keeps a Windows PC awake while jobs run.
- `core/secrets.mjs` finds passwords and keys. Skill pack uses it too.
- `stand-in.mjs` plays Claude in the tests. `stand-in: page` in a prompt picks what it does.

## What keeps it safe

- The original project is only read. "Bring it into my project" is the one thing that changes it, and it asks first.
- The copy has no link to GitHub while Claude works. In a git project, what isn't committed stays behind. `.env` files and the like never come along.
- Claude Code starts with `--restricted`, `--permission-mode dontAsk` and a list of what is allowed: reading and editing in the copy, and the project's own build and test commands. An older Claude Code without those is refused.
- Anything Claude leaves in the copy's git settings or hooks is thrown away before Workshop uses git there.
- Only the new branch is ever uploaded, by Workshop, never forced and never merged. Nothing goes up if a change looks like it holds a key, until the person says it's fine.
- Closing Workshop ends the job and everything it started. The job is marked as interrupted, and what was made is kept.

**What it can't promise.** Claude Code has no sandbox on Windows, and a project's build scripts can do anything the person can. The screen says so before the first night. The key scan catches most keys, not all of them.

## Other tools

`ctx.tool('night-shift')?.add({ title, prompt, from })` puts a job in the list and doesn't start it. `working()` says if one is running, and `working` is emitted as `{ on }` when that changes.

## Data

In `night-shift/` in Workshop's data folder: `jobs.json`, `shift.json`, `agreed.json`, `logs/`, `backups/`, the pictures in `files/`, and the copies in `copies/`. New projects someone keeps go to `Workshop projects` in their home folder.

## Limits

- Only projects with a `package.json` get their build and tests run. Plain pages are opened in a browser.
- Git submodules aren't copied.

## Not tested

Everything was built on Linux, with a folder standing in for GitHub and a stand-in for `gh`. These need a try on the real PC:

- `awake.ps1`. It parses, its C# compiles and its loop works, but the Windows calls that keep the PC awake and end a group of programs have never run.
- `taskkill` for the stop button and the time limit.
- Claude Code's rules for PowerShell commands.
- "Show the folder" in Explorer.
- A real draft with `gh`, and the sign-in Git for Windows uses.
