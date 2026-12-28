#!/usr/bin/env node
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Runs only the guards that the current change can break: `bun run check:changed [--fix]`.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

import { remembering, stepKey } from './check-changed/memo.mjs'
import { LOCALES, planSteps, reminders, under } from './check-changed/plan.mjs'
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

function execute({ name, cwd = '.', command, hint, needs, tells }) {
  if (needs && !existsSync(path.join(ROOT, needs))) return Promise.resolve({ name, skipped: needs })

  return new Promise((resolve) => {
    const child = spawn(command[0], command.slice(1), { cwd: path.join(ROOT, cwd) })
    let output = ''

    const collect = (chunk) => {
      output += chunk
    }

    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    child.on('error', () => resolve({ name, skipped: command[0] }))
    child.on('close', (code) => resolve({ name, hint, tells, code: code ?? 1, output }))
  })
}

const run = remembering(execute, stateFile('steps'), (step) =>
  stepKey(step, baseCommit(), fileHashes()),
)

function report({ name, hint, tells, code, output, skipped, again }) {
  if (skipped) return console.log(`SKIP  ${name}: ${skipped} is not installed, so this did not run`)
  const told = tells ? `: ${output.trim().split('\n').at(-1)}` : ''

  const note = again ? ' (passed before, nothing it reads changed)' : ''

  console.log(`${code === 0 ? 'ok  ' : 'FAIL'}  ${name}${told}${note}`)

  if (code === 0) return
  const lines = output.split('\n').filter((line) => line && !/^\{"ts"|^\(pass\)|^✔/u.test(line))

  console.log(lines.slice(-40).join('\n'))
  if (hint) console.log(`hint: ${hint}`)
}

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

  return results.filter((result) => result.code).map((result) => result.name)
}

const fix = process.argv.includes('--fix')
const files = changedFiles()

if (fix && under(files, LOCALES)) {
  spawnSync('node', ['apps/desktop/scripts/sort-locales.mjs'], { cwd: ROOT })
}
const failed = await runSteps(planSteps(files, { fix }), fix)

console.log(
  `\n${files.length} changed files, ${failed.length} failing: ${failed.join(', ') || 'none'}`,
)
for (const note of reminders(files, readFile)) console.log(`note: ${note}`)
console.log(
  'Not covered: typecheck, every other test, and looking at the screen. Run them or name them in your answer.',
)
if (failed.length === 0) lastPass.write({ fingerprint: fingerprint() })
process.exit(failed.length > 0 ? 1 : 0)
