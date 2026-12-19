// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import {
  formatMarkdownTable,
  parseArgs,
  percentile,
  runBenchmark,
  SCENARIOS,
} from './skyberga-bench.mjs'

const SCRIPT = join(import.meta.dirname, 'skyberga-bench.mjs')

test('percentile computes nearest-rank p50 and p95 cleanly', () => {
  assert.equal(percentile([], 50), null)
  assert.equal(percentile([10, 20, 30, 40, 50], 50), 30)
  assert.equal(
    percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20], 95),
    19,
  )
  assert.throws(() => percentile([1, 2], 0), RangeError)
  assert.throws(() => percentile([1, 2], 101), RangeError)
})

test('parseArgs validates flags and fails with clear messages on bad input', () => {
  const defaults = parseArgs([])

  assert.equal(defaults.mode, 'no-model')
  assert.equal(defaults.warmup, 3)
  assert.equal(defaults.runs, 20)
  assert.equal(defaults.scenario, 'all')

  assert.throws(() => parseArgs(['--mode', 'cloud']), /Invalid --mode/)
  assert.throws(() => parseArgs(['--runs', '0']), /Invalid --runs/)
  assert.throws(() => parseArgs(['--scenario', 'does-not-exist']), /Unknown --scenario/)
  assert.throws(() => parseArgs(['--bogus']), /Unknown argument/)
})

test('runBenchmark executes all 12 baseline scenarios offline and writes privacy-safe JSONL', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'skyberga-bench-test-'))
  const outFile = join(dir, 'baseline.jsonl')

  try {
    const { records, summary } = await runBenchmark({
      mode: 'no-model',
      warmup: 1,
      runs: 5,
      out: outFile,
    })

    assert.equal(summary.length, SCENARIOS.length)
    assert.equal(records.length, SCENARIOS.length * 5)

    for (const item of summary) {
      assert.equal(item.runs, 5)
      assert.equal(item.matchedExpected, 5, `${item.scenario} should match expected outcome`)
      assert.ok(typeof item.effectP50Ms === 'number' && item.effectP50Ms >= 0)
      assert.ok(typeof item.effectP95Ms === 'number' && item.effectP95Ms >= item.effectP50Ms)
    }

    const lines = readFileSync(outFile, 'utf8').trim().split('\n')

    assert.equal(lines.length, SCENARIOS.length * 5)
    for (const line of lines) {
      const row = JSON.parse(line)

      assert.deepEqual(
        Object.keys(row).filter(
          (key) => !['scenario', 'mode', 'run', 'at', 'marks', 'ok', 'error'].includes(key),
        ),
        [],
      )
      assert.equal(row.marks.inputAt, 0)
      assert.equal(row.marks.humanWaitMs, 0)
    }

    const table = formatMarkdownTable(summary, {
      mode: 'no-model',
      warmup: 1,
      runs: 5,
      fixture: null,
    })

    assert.match(table, /\| instant-scroll \| 5 \| 5\/5 \|/)
    assert.match(table, /\| verify-save-fake \| 5 \| 5\/5 \|/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('fake-model mode reflects simulated model latency separately from no-model', async () => {
  const fast = await runBenchmark({
    mode: 'no-model',
    scenario: 'instant-scroll',
    warmup: 0,
    runs: 3,
  })
  const simulated = await runBenchmark({
    mode: 'fake-model',
    scenario: 'instant-scroll',
    warmup: 0,
    runs: 3,
    modelDelayMs: 8,
  })

  assert.ok(simulated.summary[0].effectP50Ms >= 5)
  assert.ok(simulated.summary[0].effectP50Ms > fast.summary[0].effectP50Ms)
})

test('CLI exits with code 2 and clear message when --fixture is missing or unsupported', () => {
  assert.throws(
    () =>
      execFileSync(process.execPath, [SCRIPT, '--fixture', '/nonexistent/skyberga-fixture'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }),
    (error) => {
      assert.equal(error.status, 2)
      assert.match(String(error.stderr), /skyberga-bench error:/)
      return true
    },
  )
})
