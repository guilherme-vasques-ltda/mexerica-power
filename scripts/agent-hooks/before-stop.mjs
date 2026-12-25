#!/usr/bin/env node
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Stop hook: runs `check:changed` on what this session changed; `--start` (SessionStart) notes how the tree was.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { reminders } from '../check-changed/plan.mjs'
import {
  changedFiles,
  fingerprint,
  lastPass,
  readFile,
  ROOT,
  stateFile,
} from '../check-changed/tree.mjs'

const MAX_RETURNS = 2

/** What the check found wrong, or null when this exact state passes. */
function failures(now) {
  if (lastPass.read()?.fingerprint === now) return null

  const { status, stdout } = spawnSync('node', ['scripts/check-changed.mjs'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 1 << 26,
  })

  return status === 0 ? null : stdout.trim().slice(-6000)
}

const input = JSON.parse(readFileSync(0, 'utf8') || '{}')
const session = stateFile(path.basename(input.session_id ?? 'unknown'))
const state = session.read()

if (process.argv.includes('--start') || !state) {
  if (!state) session.write({ seen: fingerprint(), returns: 0 })
  process.exit(0)
}
// The limit counts returns within one turn; a new message from the person starts again.
const returns = input.stop_hook_active ? state.returns : 0
const now = fingerprint()

if (process.env.MEXERICA_SKIP_AGENT_CHECK || now === state.seen || returns >= MAX_RETURNS) {
  process.exit(0)
}
// Sent back already and nothing changed since: the agent has said why it leaves it like this.
if (input.stop_hook_active && state.asked === now) process.exit(0)
const failed = failures(now)
// A note is a judgement call, so it is raised once and the answer is accepted.
const notes = state.noted ? [] : reminders(changedFiles(), readFile)

if (!failed && notes.length === 0) {
  session.write({ ...state, seen: now, returns: 0 })
  process.exit(0)
}
session.write({ ...state, returns: returns + 1, noted: true, asked: now })
const items = [failed, ...(failed ? [] : notes)].filter(Boolean).join('\n')

console.log(
  JSON.stringify({
    decision: 'block',
    reason: `Before you finish, \`bun run check:changed\` has something open:\n\n${items}\n\nFix what is yours (\`bun run check:changed --fix\` handles lint style, format and key order). If an item is not yours or does not apply, say which and why. Then give your whole final answer again, in at most 100 words, for someone who did not see this message.`,
  }),
)
