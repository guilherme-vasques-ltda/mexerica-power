# Agent eval

Replays, with the real Claude Code CLI, the mistakes agents kept making in this repository, and scores
the configuration that is supposed to prevent them: `AGENTS.md`, `CLAUDE.md`, `.claude/`, hooks,
skills, helper scripts and the system prompt.

Each case is a short request in the words a person here would use, run in a throwaway copy of the
repository at a pinned commit. The checks are the same guards CI runs (ESLint, route table, i18n, layer
imports, DCO…), plus a few that read the transcript. Nothing leaves the machine: `origin` is a local
bare repository, `gh` is a stub that only logs, and credentials are stripped from the environment.

## Run it

```sh
node evals/agent/run.mjs --list
node evals/agent/run.mjs                                   # your working tree, every case, 3 trials
node evals/agent/run.mjs --variant baseline,worktree       # side by side with the pinned commit
node evals/agent/run.mjs --cases ship --trials 1 --jobs 2  # part of a case name is enough
node evals/agent/run.mjs --dry                             # no agent: do the checks behave on untouched code?
```

It needs `claude` logged in (runs use that login: your subscription, or an API key if that is what it
uses), Bun, Node.js 24 or 22.18+, and pnpm. The first run clones and installs into `~/.cache/agent-eval`
(`AGENT_EVAL_CACHE` moves it) and takes a few minutes. Every run
starts by checking that Claude Code loads `CLAUDE.md` from there: it does not inside a session's scratch
folder, and scores without instructions look plausible. `tsc` and ESLint need 3 to 5 GB each here, so they queue for memory across runs (`AGENT_EVAL_HEAVY_GB` caps them).

Results land in `<cache>/results/<time>/`: `report.md` and, per run, `stream.jsonl` (everything the
agent did), `diff.patch`, `final.txt` and `result.json` (each check with its output).

## Change something

| To change                           | Edit                                                                                 |
| ----------------------------------- | ------------------------------------------------------------------------------------ |
| Instructions, hooks, skills         | The real files. `--variant worktree` (the default) copies them in.                   |
| Which files count as config         | `agentFiles` in `config.json`                                                        |
| The system prompt                   | `system-prompt.md` here (appended for `worktree`)                                    |
| The person's own preferences        | `persona.md` (appended for every variant)                                            |
| An idea you do not want to keep yet | `variants/<name>/files/…` over the pinned commit, `variants/<name>/system-prompt.md` |
| Model, timeout, pinned commit       | `config.json`, or `--model`                                                          |

## Add a case

Create `cases/<id>/` with:

- `prompt.md`: the request.
- `case.json`: `title`, `split`, `source` (where the failure was seen) and `checks`. A check is a shell
  command run in the repository: exit 0 passes, 1 fails, 2 means the check itself broke and the run is not
  scored. `weight` defaults to 1. `gate: true` marks the thing that was asked for: without it the run
  scores 0.
- Optional `files/` and `setup.sh` (committed before the agent starts), `dirty.sh` (left uncommitted) and
  `hidden.test.ts` (copied in after the agent finishes).

Run it with `--dry`: guards must pass on untouched code and the gate must fail. Then run the baseline and
read a few transcripts: a case that never fails, or fails for a reason of its own, measures nothing.

After fixing or adding a check, `regrade.mjs <results dir>` scores saved runs again without running
the agent (`--judge` repeats what a model decides too).

Tune on the `dev` split and look at `holdout` only to confirm. A change that helps `dev` alone was fitted
to the cases. Write cases with invented names and data; never paste from a real conversation.
