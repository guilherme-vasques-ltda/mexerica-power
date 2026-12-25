#!/usr/bin/env node
// regrade.mjs <results dir>...: after fixing a check, scores saved runs again without running the agent.
// Only checks that read the saved run are repeated; those that need the repository keep their result.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { grade, loadCases, runCheck } from './lib/cases.mjs'
import { formatReport } from './lib/report.mjs'
import { EVAL_DIR } from './lib/sandbox.mjs'

const FROM_SAVED_RUN = /checks\/(?:has|brief|final|language|rtl)\.mjs/
const cases = new Map(loadCases({}).map((testCase) => [testCase.id, testCase]))

async function regrade(file) {
  const runDir = path.dirname(file)
  const record = JSON.parse(readFileSync(file, 'utf8'))
  const testCase = cases.get(record.case)

  if (!testCase) return record
  const env = { ...process.env, EVAL_DIR, EVAL_RUN_DIR: runDir, EVAL_CASE_DIR: testCase.dir }

  record.checks = await Promise.all(
    record.checks.map((saved) => {
      const check = testCase.checks.find(({ id }) => id === saved.id)

      return check && FROM_SAVED_RUN.test(check.run) ? runCheck(check, runDir, env) : saved
    }),
  )
  record.score = grade(record.checks)
  writeFileSync(file, JSON.stringify(record, null, 2))

  return record
}

const records = []

const inside = (dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(dir, entry.name))

for (const dir of process.argv.slice(2)) {
  for (const runDir of inside(dir).flatMap(inside).flatMap(inside)) {
    const file = path.join(runDir, 'result.json')

    if (existsSync(file)) records.push(await regrade(file))
  }
}
console.log(formatReport(records))
