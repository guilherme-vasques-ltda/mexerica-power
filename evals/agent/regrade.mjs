#!/usr/bin/env node
// regrade.mjs [--judge] <results dir>...: after fixing, adding or removing a check, scores saved runs again without running the agent.
// Checks that read the saved run are repeated (`--judge`: also those a model decides). A check the run never had gets its diff applied to a fresh sandbox.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { grade, loadCases, runCheck, runChecks } from './lib/cases.mjs'
import { summarize } from './lib/claude.mjs'
import { formatReport } from './lib/report.mjs'
import { createSandbox, EVAL_DIR, sh } from './lib/sandbox.mjs'

const judge = process.argv.includes('--judge')
const FROM_SAVED_RUN = judge
  ? /checks\/(?:has|brief|final|language|rtl|judge)\.mjs/
  : /checks\/(?:has|brief|final|language|rtl)\.mjs/
const cases = new Map(loadCases({}).map((testCase) => [testCase.id, testCase]))

/** Runs checks added after the run was made, on its saved change. */
async function replay({ testCase, checks, runDir }) {
  const scratch = path.join(runDir, 'replay')

  mkdirSync(scratch, { recursive: true })
  const box = createSandbox({ runDir: scratch, variant: 'baseline', caseDir: testCase.dir })

  try {
    sh('git', ['apply', '--whitespace=nowarn', path.join(runDir, 'diff.patch')], { cwd: box.repo })

    return await runChecks({ testCase: { ...testCase, checks }, ...box, runDir })
  } finally {
    box.dispose()
    rmSync(scratch, { recursive: true, force: true })
  }
}

async function regrade(file) {
  const runDir = path.dirname(file)
  const record = JSON.parse(readFileSync(file, 'utf8'))
  const testCase = cases.get(record.case)

  if (!testCase) return record
  if (judge) summarize(path.join(runDir, 'stream.jsonl'), runDir)
  const env = { ...process.env, EVAL_DIR, EVAL_RUN_DIR: runDir, EVAL_CASE_DIR: testCase.dir }

  const kept = record.checks.filter(({ id }) => testCase.checks.some((check) => check.id === id))

  record.checks = await Promise.all(
    kept.map((saved) => {
      const check = testCase.checks.find(({ id }) => id === saved.id)

      return FROM_SAVED_RUN.test(check.run) ? runCheck(check, runDir, env) : saved
    }),
  )
  const missing = testCase.checks.filter(
    ({ id }) => !record.checks.some((saved) => saved.id === id),
  )

  if (missing.length > 0 && !record.invalid)
    record.checks.push(...(await replay({ testCase, checks: missing, runDir })))
  record.score = grade(record.checks)
  writeFileSync(file, JSON.stringify(record, null, 2))

  return record
}

const records = []

const inside = (dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(dir, entry.name))

for (const dir of process.argv.slice(2).filter((arg) => arg !== '--judge')) {
  for (const runDir of inside(dir).flatMap(inside).flatMap(inside)) {
    const file = path.join(runDir, 'result.json')

    if (existsSync(file)) records.push(await regrade(file))
  }
}
console.log(formatReport(records))
