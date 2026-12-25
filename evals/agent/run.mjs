#!/usr/bin/env node
// Agent eval runner. See README.md in this folder.
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'

import { captureDiff, grade, loadCases, runChecks } from './lib/cases.mjs'
import { runClaude } from './lib/claude.mjs'
import { requireInstructions } from './lib/instructions.mjs'
import { formatReport } from './lib/report.mjs'
import { CACHE_DIR, config, createSandbox, prepareBase } from './lib/sandbox.mjs'

const { values: opts } = parseArgs({
  options: {
    variant: { type: 'string', default: 'worktree' },
    cases: { type: 'string' },
    split: { type: 'string' },
    trials: { type: 'string', default: '3' },
    jobs: { type: 'string', default: '4' },
    model: { type: 'string', default: config.model },
    out: { type: 'string' },
    keep: { type: 'boolean', default: false },
    list: { type: 'boolean', default: false },
    dry: { type: 'boolean', default: false },
  },
})
const cases = loadCases({ only: opts.cases?.split(','), split: opts.split })

// The judge has nothing to read when no agent ran.
if (opts.dry)
  for (const c of cases) c.checks = c.checks.filter((check) => !check.run.includes('judge.mjs'))

if (opts.list) {
  for (const c of cases) console.log(`${c.id.padEnd(28)} ${c.split.padEnd(8)} ${c.title}`)
  process.exit(0)
}
const out = path.resolve(
  opts.out ?? path.join(CACHE_DIR, 'results', new Date().toISOString().replace(/[:.]/g, '-')),
)

async function trial({ testCase, variant, n }) {
  const runDir = path.join(out, variant, testCase.id, String(n))

  mkdirSync(runDir, { recursive: true })
  const box = createSandbox({ runDir, variant, caseDir: testCase.dir })

  try {
    return await score({ testCase, variant, n, runDir, box })
  } finally {
    if (!opts.keep) box.dispose()
  }
}

async function score({ testCase, variant, n, runDir, box }) {
  const run = opts.dry
    ? dryRun(runDir)
    : await runClaude({
        prompt: testCase.prompt,
        cwd: box.repo,
        env: box.env,
        isolated: box.mounted,
        runDir,
        variant,
        model: opts.model,
      })

  captureDiff({ ...box, runDir })
  // A run cut short by the service or by the timeout says nothing about the configuration, so it is reported and never scored.
  const invalid = !run.ok && run.subtype !== 'error_max_turns'
  const checks = invalid ? [] : await runChecks({ testCase, ...box, runDir })

  const broken = checks.some((check) => check.broken)
  const score = grade(checks)
  const record = {
    case: testCase.id,
    split: testCase.split,
    variant,
    trial: n,
    model: opts.model,
    invalid: invalid || broken,
    score,
    run,
    checks,
  }

  writeFileSync(path.join(runDir, 'result.json'), JSON.stringify(record, null, 2))
  const failed = checks.filter((check) => !check.pass).map((check) => check.id)
  const status = record.invalid ? 'INVALID' : score.toFixed(2)

  console.log(
    `${status}  ${variant}/${testCase.id}#${n}  ${run.seconds}s $${run.costUsd.toFixed(2)}  ${failed.join(', ') || run.message || 'all checks pass'}`,
  )

  return record
}

/** No agent: shows what each check says about untouched code. Guards should pass, feature checks should fail. */
function dryRun(runDir) {
  writeFileSync(path.join(runDir, 'transcript.json'), '[]')
  writeFileSync(path.join(runDir, 'final.txt'), '')

  return { ok: true, subtype: 'dry', costUsd: 0, turns: 0, seconds: 0 }
}

prepareBase()
if (!opts.dry) await requireInstructions(out)
const queue = []

for (let n = 1; n <= Number(opts.trials); n++) {
  for (const variant of opts.variant.split(','))
    for (const testCase of cases) queue.push({ testCase, variant, n })
}
console.log(`${queue.length} runs, ${opts.jobs} at a time, model ${opts.model}\nresults: ${out}`)
const records = []

async function worker() {
  for (let job = queue.shift(); job; job = queue.shift()) {
    try {
      records.push(await trial(job))
    } catch (error) {
      console.error(`ERROR ${job.variant}/${job.testCase.id}#${job.n}: ${error.message}`)
    }
  }
}
await Promise.all(Array.from({ length: Number(opts.jobs) }, worker))
const report = formatReport(records)

writeFileSync(path.join(out, 'report.md'), report)
writeFileSync(path.join(out, 'records.json'), JSON.stringify(records, null, 1))
console.log(`\n${report}`)
