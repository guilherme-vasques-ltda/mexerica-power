import assert from 'node:assert/strict'
import { test } from 'node:test'

import { selectTree, summarize, verdict } from './measure-idle-calc.mjs'
import { parseArgs, parseProcStat, parsePsTime, parsePss } from './measure-idle.mjs'

const BUDGET = { memoryMiB: 300, cpuPercentOfCore: 5 }
const proc = (pid, ppid, name, memKiB, cpuSeconds) => ({
  pid,
  ppid,
  name,
  memKiB,
  cpuSeconds,
  start: `s${pid}`,
})

const TABLE = [
  proc(1, 0, 'init', 9000, 50),
  proc(100, 1, 'mexerica', 120 * 1024, 10),
  proc(101, 100, 'mexerica-renderer', 80 * 1024, 4),
  proc(102, 101, 'mexerica-gpu', 20 * 1024, 1),
  proc(200, 1, 'bash', 4000, 1),
  proc(300, 100, 'node', 30 * 1024, 2),
  proc(301, 300, 'ps', 1000, 0),
]

test('selects the root and every descendant, nothing else', () => {
  assert.deepEqual(
    [...selectTree(TABLE, { roots: [100] })].sort((a, b) => a - b),
    [100, 101, 102, 300, 301],
  )
})

test('leaves the sampler and its children out of the measured set', () => {
  assert.deepEqual(
    [...selectTree(TABLE, { roots: [100], exclude: [300] })].sort((a, b) => a - b),
    [100, 101, 102],
  )
})

test('seeds by name and ignores roots that are gone', () => {
  assert.deepEqual([...selectTree(TABLE, { roots: [999], match: /^mexerica-gpu$/ })], [102])
})

test('sums PSS, which already splits shared pages, instead of counting them twice', () => {
  // Two processes of 100 MiB RSS sharing 60 MiB: PSS is 40 + 30 = 70 MiB each, 140 MiB together, not 200.
  const rows = [proc(1, 0, 'a', 70 * 1024, 0), proc(2, 1, 'b', 70 * 1024, 0)]
  const s = summarize([
    { t: 0, rows },
    { t: 10, rows },
  ])

  assert.equal(s.memoryAvgMiB, 140)
  assert.equal(s.memoryPeakMiB, 140)
})

test('averages memory across samples and reports the peak', () => {
  const s = summarize([
    { t: 0, rows: [proc(1, 0, 'a', 100 * 1024, 0)] },
    { t: 5, rows: [proc(1, 0, 'a', 200 * 1024, 0)] },
    { t: 10, rows: [proc(1, 0, 'a', 150 * 1024, 0)] },
  ])

  assert.equal(s.memoryAvgMiB, 150)
  assert.equal(s.memoryPeakMiB, 200)
})

test('CPU is the time spent inside the window over the elapsed wall time', () => {
  const s = summarize([
    { t: 0, rows: [proc(1, 0, 'a', 0, 100), proc(2, 1, 'b', 0, 40)] },
    { t: 150, rows: [proc(1, 0, 'a', 0, 103), proc(2, 1, 'b', 0, 41)] },
    { t: 300, rows: [proc(1, 0, 'a', 0, 106), proc(2, 1, 'b', 0, 43)] },
  ])

  assert.equal(s.cpuPercentOfCore, percent((6 + 3) / 300))
  assert.equal(s.elapsedSeconds, 300)
})

test('a process born mid-window counts all its CPU; one that dies keeps what it used', () => {
  const s = summarize([
    { t: 0, rows: [proc(1, 0, 'a', 1024, 10), proc(3, 1, 'dies', 1024, 5)] },
    {
      t: 50,
      rows: [proc(1, 0, 'a', 1024, 10), proc(3, 1, 'dies', 1024, 7), proc(4, 1, 'born', 1024, 1)],
    },
    { t: 100, rows: [proc(1, 0, 'a', 1024, 11), proc(4, 1, 'born', 1024, 3)] },
  ])

  assert.equal(s.cpuPercentOfCore, percent((1 + 2 + 3) / 100))
  assert.equal(s.processesSeen, 3)
  assert.equal(s.processesAtEnd, 2)
  assert.equal(s.memoryAvgMiB, 2.33)
})

test('a reused pid is a different process and does not subtract the old CPU time', () => {
  const s = summarize([
    { t: 0, rows: [{ ...proc(7, 0, 'old', 0, 90), start: 'early' }] },
    { t: 100, rows: [{ ...proc(7, 0, 'new', 0, 2), start: 'late' }] },
  ])

  assert.equal(s.cpuPercentOfCore, 2)
})

test('passes at the limits and fails just above them', () => {
  const opts = { metric: 'pss', windowSeconds: 300 }
  const base = { elapsedSeconds: 300, processesAtEnd: 3, memoryAvgMiB: 300, cpuPercentOfCore: 5 }

  assert.equal(verdict(base, BUDGET, opts).status, 'pass')
  assert.deepEqual(verdict({ ...base, memoryAvgMiB: 300.01 }, BUDGET, opts), {
    status: 'fail',
    reasons: ['memory 300.01 MiB > 300 MiB'],
  })
  assert.deepEqual(verdict({ ...base, cpuPercentOfCore: 5.01 }, BUDGET, opts).reasons, [
    'CPU 5.01% > 5% of a core',
  ])
})

test('fails when nothing is left to measure or the window was cut short', () => {
  const opts = { metric: 'pss', windowSeconds: 300 }
  const base = { elapsedSeconds: 300, processesAtEnd: 3, memoryAvgMiB: 1, cpuPercentOfCore: 0 }

  assert.equal(verdict({ ...base, processesAtEnd: 0 }, BUDGET, opts).status, 'fail')
  assert.equal(verdict({ ...base, elapsedSeconds: 120 }, BUDGET, opts).status, 'fail')
})

test('RSS over the PSS budget is inconclusive, RSS under it is a pass', () => {
  const opts = { metric: 'rss', windowSeconds: 300 }
  const base = { elapsedSeconds: 300, processesAtEnd: 3, memoryAvgMiB: 280, cpuPercentOfCore: 1 }

  assert.equal(verdict(base, BUDGET, opts).status, 'pass')
  assert.equal(verdict({ ...base, memoryAvgMiB: 400 }, BUDGET, opts).status, 'inconclusive')
  assert.equal(
    verdict({ ...base, memoryAvgMiB: 400, cpuPercentOfCore: 9 }, BUDGET, opts).status,
    'fail',
  )
})

test('memory it cannot read makes an otherwise passing run inconclusive, never a pass', () => {
  const opts = { metric: 'pss', windowSeconds: 300 }
  const rows = [proc(1, 0, 'a', 10 * 1024, 0), { ...proc(2, 1, 'b', 0, 0), memKiB: null }]
  const s = summarize([
    { t: 0, rows },
    { t: 300, rows },
  ])

  assert.equal(s.memoryAvgMiB, 10)
  assert.equal(s.memoryUnreadable, 1)
  assert.equal(verdict(s, BUDGET, opts).status, 'inconclusive')
  assert.equal(verdict({ ...s, cpuPercentOfCore: 50 }, BUDGET, opts).status, 'fail')
})

test('parses /proc stat with spaces and parentheses in the name', () => {
  const fields = ['S', '42', ...Array(9).fill('0'), '250', '150', ...Array(6).fill('0'), '987654']
  const stat = parseProcStat(`1234 (Mexerica (Helper) x) ${fields.join(' ')}`, 100)

  assert.deepEqual(stat, { name: 'Mexerica (Helper) x', ppid: 42, cpuSeconds: 4, start: '987654' })
})

test('reads Pss from smaps_rollup and ps CPU time formats', () => {
  assert.equal(parsePss('Rss:     1964 kB\nPss:      285 kB\nPss_Dirty:   136 kB\n'), 285)
  assert.equal(parsePss('Rss: 1 kB\n'), null)
  assert.equal(parsePsTime('0:01.50'), 1.5)
  assert.equal(parsePsTime('01:02:03'), 3723)
  assert.equal(parsePsTime('2-00:00:10'), 172_810)
})

test('needs a root or a name and rejects bad numbers', () => {
  assert.throws(() => parseArgs([]), /--pid <root> or --match/)
  assert.throws(() => parseArgs(['--pid', '0']), /positive integer/)
  assert.throws(() => parseArgs(['--pid']), /needs a value/)
  assert.throws(() => parseArgs(['--bogus']), /unknown option/)
  const opts = parseArgs(['--pid', '10', '--pid', '11', '--window', '60', '--json'])

  assert.deepEqual(opts.pids, [10, 11])
  assert.equal(opts.window, 60)
  assert.equal(opts.json, true)
})

function percent(fraction) {
  return Math.round(fraction * 100 * 100) / 100
}
