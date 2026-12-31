#!/usr/bin/env node
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Git's pre-push hook: stops a push whose lint, types or format CI would refuse.
import { spawnSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { install, notInstalled } from './before-push/install.mjs'
import {
  commitToCheck,
  HEAVY_FREE_BYTES,
  MAX_FILES,
  notAboutTheCode,
  pushSteps,
} from './before-push/plan.mjs'
import { takeTurn } from './before-push/turn.mjs'
import { execute, report } from './check-changed/execute.mjs'
import { remembering, stepKey } from './check-changed/memo.mjs'
import { fileHashes, ROOT, stateFile } from './check-changed/tree.mjs'

const WAIT_MS = 3 * 60_000
const STEP_MS = 4 * 60_000
const LOCK = path.join(os.tmpdir(), `mexerica-before-push-${os.userInfo().username}.lock`)

const git = (...args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' }).stdout.trim()
const say = (text) => console.log(`pre-push: ${text}`)
const started = Date.now()

/** One line per push, kept inside .git and shared by every worktree of this clone. */
function record(outcome, details = {}) {
  const file = path.resolve(ROOT, git('rev-parse', '--git-common-dir'), 'before-push.jsonl')

  const line = {
    at: new Date().toISOString(),
    branch: git('branch', '--show-current'),
    outcome,
    seconds: Math.round((Date.now() - started) / 1000),
    ...details,
  }

  appendFileSync(file, `${JSON.stringify(line)}\n`)
}

function leave(outcome, details) {
  record(outcome, details)
  process.exit(outcome === 'stopped' ? 1 : 0)
}

async function runSteps(steps, base) {
  const failed = []
  const unchecked = []

  const run = remembering(
    (step) => execute(step, { timeout: STEP_MS }),
    stateFile('push-steps'),
    (step) => stepKey(step, base, fileHashes()),
  )

  for (const step of steps) {
    if (step.heavy && os.platform() === 'linux' && os.freemem() < HEAVY_FREE_BYTES) {
      unchecked.push(`${step.name} (little free memory)`)
      continue
    }
    const result = await run(step)
    const excuse = result.code === 0 ? null : notAboutTheCode(result)

    if (excuse) unchecked.push(`${step.name} (${excuse})`)
    else report(result)
    if (result.code && !excuse) failed.push(step.name)
  }

  return { failed, unchecked }
}

async function main() {
  if (process.env.GITHUB_ACTIONS) return
  const reason = process.env.MEXERICA_SKIP_PUSH_CHECK?.trim()

  if (reason !== undefined) {
    if (reason.length < 10) {
      say('say why in MEXERICA_SKIP_PUSH_CHECK, in a few words.')
      leave('stopped', { failed: ['reason'] })
    }
    say(`skipped: ${reason}`)
    leave('skipped', { reason })
  }
  const { commit, skip } = commitToCheck(readFileSync(0, 'utf8'), git('rev-parse', 'HEAD'))

  if (skip) return say(`nothing checked: ${skip}.`)
  const base = git('merge-base', commit, 'origin/main')

  if (!base) return say('nothing checked: origin/main is not here.')
  const files = git('diff', '--name-only', '--diff-filter=d', base, commit)
    .split('\n')
    .filter(Boolean)
  const steps = pushSteps(files)

  if (steps.length === 0) return
  if (files.length > MAX_FILES) {
    say(`${files.length} files is too many to check here; CI will.`)
    leave('unchecked', { unchecked: ['size'] })
  }
  const edited = git('diff', '--name-only', 'HEAD', '--', ...files)

  if (edited) say(`these have edits that are not in the push, and the check reads them:\n${edited}`)
  const giveBack = await takeTurn(LOCK, {
    waitMs: WAIT_MS,
    onWait: () => say('another check is running on this machine; waiting for it.'),
  })

  if (!giveBack) {
    say('the machine is busy, so nothing was checked here. CI will.')
    leave('unchecked', { unchecked: ['turn'] })
  }
  process.once('exit', giveBack)
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => process.exit(1))
  const missing = notInstalled(steps, ROOT)

  if (missing.length > 0) {
    say(`installing packages in ${missing.join(', ')}, without their scripts.`)
    install(missing, ROOT)
  }
  const { failed, unchecked } = await runSteps(steps, base)

  if (unchecked.length > 0) say(`not checked here, CI will: ${unchecked.join(', ')}.`)
  if (failed.length === 0) leave(unchecked.length > 0 ? 'unchecked' : 'passed', { unchecked })
  say(`stopped: ${failed.join(', ')}.`)
  say('lint and format: bun run check:changed --fix, then commit and push again.')
  say('Not yours? MEXERICA_SKIP_PUSH_CHECK="why" git push')
  leave('stopped', { failed, unchecked })
}

await main()
