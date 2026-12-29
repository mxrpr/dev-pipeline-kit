# dev-pipeline-kit

Ready-made commands, skills and helper agents for **Claude Code**.

Install it once, and Claude Code works like a small development team. A request is planned first. Then each part is written, tested and reviewed by its own helper agents, and you approve every step.

## Contents

- [What you need](#what-you-need)
- [Install](#install)
- [How to use it](#how-to-use-it)
- [What's inside](#whats-inside)
- [Optional extras](#optional-extras)
- [Update or remove](#update-or-remove)
- [More documentation](#more-documentation)

## What you need

- [Claude Code](https://docs.claude.com/en/docs/claude-code), installed and signed in
- `git` in the projects you work on
- For the optional extras only: `bash` and `jq` (Linux, macOS, or WSL on Windows)
- For the [review lessons matrix](#review-lessons-matrix) only: `python3`

## Install

Type these two commands inside Claude Code:

```
/plugin marketplace add mxrpr/dev-pipeline-kit
/plugin install devkit@dev-pipeline-kit
```

Then run `/reload-plugins` (or restart Claude Code). The kit now works in all your projects. It installs as the plugin **devkit**, so its commands are `/devkit:dev-pipeline` and `/devkit:feature`, and its agents are named `devkit:code-agent`, `devkit:code-review` and so on. It leaves your own files in `~/.claude/` alone.

Optional: a side pane that shows the plan steps, the running agents and how full the context is. Details are in [UI mods](#ui-mods).

```
/plugin install dev-pipeline-mode@dev-pipeline-kit
```

To install `devkit` for one project only (shared with your team through `.claude/settings.json`), run in a terminal inside the project:

```bash
claude plugin install devkit@dev-pipeline-kit --scope project
```

## How to use it

Open Claude Code in your project folder and type one of these.

**Build or fix something** (use this most of the time):

Give it a short description, or a plan you already wrote:

```
/devkit:dev-pipeline Fix the sync so a deleted user's rows are skipped instead of failing the batch
/devkit:dev-pipeline docs/plans/login-rework.md
```

What happens:

1. Claude turns the description or plan into a checklist of small parts in `plan.md`, and **stops**.
2. You read the plan, answer any open questions, and say **go**.
3. Each part is written by one agent, tested, then reviewed by another. A part counts as done only when its tests pass and the review passes. Every part gets its own test plan, test writing and test run; documentation-only parts skip review and tests. Claude asks before starting the next part. After the last part, three fresh reviewers check the whole branch (state, scale, tests), then the full test suite runs.
4. If something keeps failing, Claude stops and tells you instead of guessing.

If the session is interrupted, run the same command again: it skips planning and continues at the first unchecked part of `plan.md`.

**Carry out a plan that already exists** (a Markdown file or a GitHub issue number):

```
/devkit:feature docs/plans/login-rework.md
/devkit:feature 142
```

This also creates a separate branch and folder (a worktree) for the work, and asks you before every commit, push or pull request.

### Which one should I use?

Both break the work into parts and hand each part to helper agents. The difference is what they start from and how far they go.

- **Use `/dev-pipeline`** when you know *what* you want but not exactly *how* to split it, and you will handle git yourself.
- **Use `/feature`** when someone has already written the plan or issue, and you want it carried out from start to pull request.

| | `/dev-pipeline` | `/feature` |
|---|---|---|
| **Best for** | everyday work, from a bug fix to a multi-part feature | carrying out a plan that is already agreed |
| **Input** | a short description or a plan file | a plan file or a GitHub issue number |
| **Planning** | the `planning` agent splits the input into parts in `plan.md` and lists open decisions | never plans: the plan is used as written; if it is unclear, Claude stops and asks |
| **Order per part** | write → test → review | write → test → review |
| **Branch and worktree** | not handled; works in your current checkout | creates its own branch and worktree first |
| **Commit, push, pull request** | not handled | each one done only after you approve it separately |
| **Progress tracking** | checkboxes in `plan.md` | a status board in `.claude/feature/status.md`, plus one log file per agent |
| **When it stops** | after 2 fix rounds on a part (test and review failures together), it stops and reports | after 3 failed fix rounds, the part is marked blocked and you decide |
| **Speed** | every part gets the full test-planning, test-writing and test-running steps; documentation-only parts skip review and tests | every part gets the full test-planning, test-writing and test-running steps |

Both pick up where they stopped if the session is interrupted: `/dev-pipeline` from `plan.md`, `/feature` from `.claude/feature/status.md`.

## What's inside

You don't need to call most of these yourself: the two commands above use them.

### Agents (helpers that each do one job)

| Agent | Job | Model |
|---|---|---|
| `planning` | splits the request into small parts in `plan.md` | Opus |
| `code-agent` | writes the code for one part | Opus |
| `code-review` | checks the code and says PASS or FAIL | Opus |
| `test-planner` | decides which tests are needed | Opus |
| `test-implementer` | writes the tests and runs them | Sonnet |
| `test-runner` | runs existing tests and reports results | Haiku |
| `git-runner` | runs git commands (asks before risky ones like push) | Haiku |
| `os-agent` | runs shell commands (asks before risky ones like delete) | Haiku |

Thinking work runs on the strong model (Opus), test writing on Sonnet, and simple, mechanical work on the cheap one (Haiku).

### Skills (rules and routines Claude loads when needed)

| Skill | What it does |
|---|---|
| `quality-bar` | the standard all code must meet |
| `feature` | the `/feature` command |
| `commit-clean` | writes clean commit messages |
| `create-worktree` | creates worktrees inside the project, under `.worktrees/` |
| `csharp-style` | C# style rules |
| `review-lessons` | sets up and updates the project's review lessons matrix |

### Known traps

`planning`, `code-agent` and `code-review` read the `CLAUDE.md` of each module or package a change touches: keep the known traps of an area there. They also read the project's skills (`.claude/skills/*/SKILL.md`, and any skill file that `CLAUDE.md` or `CLAUDE.local.md` points to) whose description matches the work, without the Skill tool: `planning` plans by them, `code-agent` builds to them and `code-review` checks the change against them.

### Review lessons matrix

An opt-in table, per project, of the mistakes that reviews keep finding. Ask Claude to "set up the review lessons matrix" in a project: the `review-lessons` skill adds a `## Review lessons matrix` section to the main checkout's `CLAUDE.local.md` (loaded in every session, also in worktrees below it) and a candidates list in `.claude/review-lessons-candidates.md`, and keeps both out of git. It can seed them from earlier comprehensive-review reports.

Then `planning` and `code-agent` work by the matching rows, `code-review` tags each finding `[row n]` or `[no row]`, and after each part, the branch review and a comprehensive review the main session updates the counts with a script. `Seen` counts the branches that made a mistake, `Again` the ones that made it after the row existed. A candidate found in 2 branches is proposed as a row (max 20 rows); a row with `Again` 2 is proposed to become a lint, test or script. You approve every new row and check. Without the section, nothing changes. The script needs `python3`; on Windows Claude runs it with `python`.

## Optional extras

The extras are not part of the `devkit` plugin. The `dev-pipeline-mode` pane is a plugin of its own (see [UI mods](#ui-mods)). For the others, clone this repository first:

```bash
git clone https://github.com/mxrpr/dev-pipeline-kit
cd dev-pipeline-kit
```

### Delegation hook

Reminds Claude to hand git, test and shell commands to the cheap helper agents instead of running them itself. Needs `jq`.

```bash
mkdir -p ~/.claude/hooks
cp extras/hooks/delegate-guard.sh ~/.claude/hooks/ && chmod +x ~/.claude/hooks/delegate-guard.sh
```

Then add this to `~/.claude/settings.json`:

```json
"hooks": {
  "PreToolUse": [
    { "matcher": "Bash",
      "hooks": [ { "type": "command", "command": "~/.claude/hooks/delegate-guard.sh" } ] }
  ]
}
```

Add `NODELEGATE` to a command to skip the reminder.

### Global guidelines

`extras/CLAUDE.md` holds when to delegate to subagents and the no-AI-attribution rule for commits. To add it to your own global instructions (appends, never overwrites):

```bash
cat extras/CLAUDE.md >> ~/.claude/CLAUDE.md
```

### UI mods

**`dev-pipeline-mode`** installs from the marketplace, with no clone. Type inside Claude Code:

```
/plugin marketplace add mxrpr/dev-pipeline-kit
/plugin install dev-pipeline-mode@dev-pipeline-kit
```

If you already added the marketplace for `devkit`, run `/plugin marketplace update dev-pipeline-kit` instead of the first command. If you copied this mod to `~/.claude/mods/` before, delete that copy and its `CLAUDE_CODE_PLUGIN_DIRS` entry first.

**`colorsage`** is copied from the clone:

```bash
mkdir -p ~/.claude/mods
cp -r extras/mods/colorsage ~/.claude/mods/
```

Then name its folder in `~/.claude/settings.json` (separate several folders with `:`, on Windows with `;`) and restart Claude Code:

```json
{ "env": { "CLAUDE_CODE_PLUGIN_DIRS": "~/.claude/mods/colorsage" } }
```

| Mod | What you get | Toggle |
|---|---|---|
| `dev-pipeline-mode` | a side pane with the model, plan steps (green done, yellow running, grey not run), running agents, background shells, most-used skills and a context fill chart | `/dev-pipeline-mode` |
| `colorsage` | two color themes: calm Sage dark and warm Newspaper | `/colorsage`, `/colornewspaper` |

### Other plugins that work well with this kit

Install commands are in [plugins.md](plugins.md).

| Plugin | What it adds |
|---|---|
| [caveman](https://github.com/juliusbrussee/caveman) | shorter, token-saving answers and helper agents |
| [comprehensive-review](https://github.com/anthropics/claude-code-security-review) | a full, multi-agent review of a whole branch |
| code-simplifier | cleans up recently changed code without changing what it does |

## Update or remove

- **Update:** `/plugin marketplace update dev-pipeline-kit`, then `/plugin update devkit@dev-pipeline-kit` (and `/plugin update dev-pipeline-mode@dev-pipeline-kit` if you installed the pane). Or turn on auto-update for the marketplace in `/plugin` → Marketplaces.
- **Upgrading from 1.x:** 2.0 drops the lesson store, `/learn-from-review` and `/lessons-compact`. Earlier versions copied `quality-bar` to `~/.claude/skills/quality-bar/`; the plugin no longer uses that copy, so delete it unless you keep your own skill there.
- **Remove:** `/plugin uninstall devkit@dev-pipeline-kit`, and `/plugin uninstall dev-pipeline-mode@dev-pipeline-kit` for the pane. Remove the other extras by hand if you installed them: `~/.claude/hooks/delegate-guard.sh` and its `settings.json` entry, the mods in `~/.claude/mods/` and their `CLAUDE_CODE_PLUGIN_DIRS` entry, and the guidelines you appended to `~/.claude/CLAUDE.md`.

## License

MIT, see [LICENSE](LICENSE).

## More documentation

| Document | Covers |
|---|---|
| [docs/dev-pipeline.md](docs/dev-pipeline.md) | `/dev-pipeline` step by step, with a diagram |
| [docs/feature.md](docs/feature.md) | `/feature` phases, fix rounds and the files it keeps |
| [plugins.md](plugins.md) | install commands for the other plugins |
