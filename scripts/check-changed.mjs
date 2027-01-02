#!/usr/bin/env node
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Runs only the guards that the current change can break: `bun run check:changed [--fix]`.
import { spawnSync } from 'node:child_process'

import { execute, report } from './check-changed/execute.mjs'
import { remembering, stepKey } from './check-changed/memo.mjs'
import { LOCALES, planSteps, reminders, under } from './check-changed/plan.mjs'
import { noRoom } from './check-changed/room.mjs'
import {
  baseCommit,
  changedFiles,
  fileHashes,
  fingerprint,
  lastPass,
  readFile,
  ROOT,
  stateFile,
} from './check-changed/tree.mjs'

// One heavy step at a time: two that start together would both find the same free memory.
let turn = Promise.resolve()

function withRoom(step) {
  if (!step.heavy) return execute(step)
  turn = turn.then(() => {
    const missing = noRoom()

    return missing ? { name: step.name, missing } : execute(step)
  })

  return turn
}

const run = remembering(withRoom, stateFile('steps'), (step) =>
  stepKey(step, baseCommit(), fileHashes()),
)

async function runSteps(steps, fix) {
  const results = []

  const settle = (result) => {
    report(result)
    results.push(result)
  }

  // Fixers write files, so they finish before anything reads them. Each lint step has its own
  // folder and they run together; the format covers all of them, so it comes after.
  const lints = steps.filter((step) => fix && step.name.startsWith('lint'))
  const formats = steps.filter((step) => fix && step.name === 'format')
  const writes = [...lints, ...formats]

  const last = steps.filter((step) => step.last)
  const rest = steps.filter((step) => !writes.includes(step) && !step.last)

  await Promise.all(lints.map((step) => run(step).then(settle)))
  for (const step of formats) settle(await run(step))
  await Promise.all(rest.map((step) => run(step).then(settle)))
  // Timing-sensitive tests get the machine to themselves.
  for (const step of last) settle(await run(step))

  return {
    failed: results.filter((result) => result.code).map((result) => result.name),
    unchecked: results.filter((result) => result.missing).map((result) => result.name),
  }
}

const fix = process.argv.includes('--fix')
const files = changedFiles()

if (fix && under(files, LOCALES)) {
  spawnSync('node', ['apps/desktop/scripts/sort-locales.mjs'], { cwd: ROOT })
}
const { failed, unchecked } = await runSteps(planSteps(files, { fix }), fix)

console.log(
  `\n${files.length} changed files, ${failed.length} failing: ${failed.join(', ') || 'none'}`,
)
for (const note of reminders(files, readFile)) console.log(`note: ${note}`)
console.log(
  'Not covered: typecheck, every other test, and looking at the screen. Run them or name them in your answer.',
)
if (unchecked.length > 0) {
  console.log(
    `NOT CHECKED, no room on this machine: ${unchecked.join(', ')}. Free some and run again, or leave it to CI and say so.`,
  )
}
if (failed.length + unchecked.length === 0) lastPass.write({ fingerprint: fingerprint() })
process.exit(failed.length > 0 ? 1 : 0)
