import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { resolveRoots, summarize, track, verdict } from './measure-idle-calc.mjs'
import {
  parseProcStat,
  parsePsLine,
  parsePsTime,
  parsePss,
  ticksPerSecond,
} from './measure-idle-read.mjs'
import { buildReport, measure, parseArgs } from './measure-idle.mjs'

const BUDGET = { memoryMiB: 300, cpuPercentOfCore: 5 }
const PSS = { metric: 'pss', windowSeconds: 300, intervalSeconds: 5 }
const MiB = 1024
const proc = (pid, ppid, name, memKiB, cpuSeconds) => ({
  pid,
  ppid,
  name,
  memKiB,
  cpuSeconds,
  childCpuSeconds: 0,
  start: `s${pid}`,
})
const pids = (rows) => rows.map((r) => r.pid).sort((a, b) => a - b)
const sample = (t, rows, extra = {}) => ({ t, lag: 0, rootsLost: false, rows, ...extra })

const TABLE = [
  proc(1, 0, 'init', 9000, 50),
  proc(100, 1, 'mexerica', 120 * MiB, 10),
  proc(101, 100, 'mexerica-renderer', 80 * MiB, 4),
  proc(102, 101, 'mexerica-gpu', 20 * MiB, 1),
  proc(200, 1, 'bash', 4000, 1),
  proc(300, 100, 'node', 30 * MiB, 2),
  proc(301, 300, 'ps', 1000, 0),
]

function start(rows, options) {
  const { roots, missing } = resolveRoots(rows, options)

  return { roots, missing, tracked: new Set(roots) }
}

test('tracks the root and every descendant, leaving the sampler tree out', () => {
  const state = start(TABLE, { pids: [100] })

  assert.deepEqual(pids(track(TABLE, { ...state, exclude: [300] }).rows), [100, 101, 102])
})

test('a child keeps being measured after it is reparented, and losing the root is reported', () => {
  const state = start(TABLE, { pids: [100] })

  track(TABLE, state)
  const later = [
    proc(1, 0, 'init', 0, 0),
    { ...proc(101, 1, 'mexerica-renderer', 1, 4) },
    proc(102, 101, 'g', 1, 1),
  ]
  const next = track(later, state)

  assert.deepEqual(pids(next.rows), [101, 102])
  assert.equal(next.rootsLost, true)
})

test('a reused pid outside the tree is a stranger, not the old child', () => {
  const state = start(TABLE, { pids: [100] })

  track(TABLE, state)
  const later = TABLE.map((r) =>
    r.pid === 102 ? { ...proc(102, 1, 'stranger', 500 * MiB, 0), start: 'late' } : r,
  )

  assert.deepEqual(pids(track(later, state).rows), [100, 101, 300, 301])
})

test('a root replaced under the same pid is lost, and the newcomer is not measured', () => {
  const state = start(TABLE, { pids: [100] })

  track(TABLE, state)
  const later = [
    proc(1, 0, 'init', 0, 0),
    { ...proc(100, 1, 'mexerica', 400 * MiB, 0), start: 'late' },
  ]
  const next = track(later, state)

  assert.deepEqual(next.rows, [])
  assert.equal(next.rootsLost, true)
})

test('reports requested roots that do not exist; --match only discovers at the start', () => {
  assert.deepEqual(resolveRoots(TABLE, { pids: [100, 999] }).missing, [999])
  const state = start(TABLE, { match: 'mexerica' })
  const later = [...TABLE, proc(400, 1, 'mexerica', 300 * MiB, 0)]

  assert.deepEqual(pids(track(later, state).rows), [100, 101, 102, 300, 301])
})

test('sums PSS, averages it across samples and keeps the peak', () => {
  // Two processes of 100 MiB RSS sharing 60 MiB: PSS is 70 MiB each, 140 MiB together, not 200.
  const s = summarize([
    sample(0, [proc(1, 0, 'a', 70 * MiB, 0), proc(2, 1, 'b', 70 * MiB, 0)]),
    sample(5, [proc(1, 0, 'a', 100 * MiB, 0)]),
    sample(10, [proc(1, 0, 'a', 120 * MiB, 0)]),
  ])

  assert.equal(s.memoryAvgMiB, 120)
  assert.equal(s.memoryPeakMiB, 140)
})

test('memory unreadable at any point is inconclusive, even after that process left', () => {
  const s = summarize([
    sample(0, [proc(1, 0, 'a', 40 * MiB, 0), { ...proc(2, 1, 'b', 0, 0), memKiB: null }]),
    sample(300, [proc(1, 0, 'a', 40 * MiB, 0)]),
  ])

  assert.equal(s.memoryGapSamples, 1)
  assert.equal(s.memoryUnreadable, 1)
  assert.equal(verdict(s, BUDGET, PSS).status, 'inconclusive')
})

test('memory over budget from the readable part alone is still a failure', () => {
  const rows = [proc(1, 0, 'a', 310 * MiB, 0), { ...proc(2, 1, 'b', 0, 0), memKiB: null }]
  const s = summarize([sample(0, rows), sample(300, rows)])

  assert.equal(verdict(s, BUDGET, PSS).status, 'fail')
})

test('compares raw values: 5 KiB over the budget fails even if it rounds to the budget', () => {
  const rows = [proc(1, 0, 'a', 300 * MiB + 5, 0)]
  const s = summarize([sample(0, rows), sample(300, rows)])

  assert.deepEqual(verdict(s, BUDGET, PSS), {
    status: 'fail',
    reasons: ['memory 300.0049 MiB > 300 MiB'],
  })
  assert.equal(buildReport([sample(0, rows), sample(300, rows)], BUDGET, PSS).memoryAvgMiB, 300)
})

test('CPU is the time spent inside the window over the wall time, born processes count from zero', () => {
  const s = summarize([
    sample(0, [proc(1, 0, 'a', 0, 100), proc(2, 1, 'b', 0, 40)]),
    sample(50, [proc(1, 0, 'a', 0, 103), proc(2, 1, 'b', 0, 41), proc(3, 1, 'born', 0, 1)]),
    sample(100, [proc(1, 0, 'a', 0, 106), proc(2, 1, 'b', 0, 43), proc(3, 1, 'born', 0, 2)]),
  ])

  assert.equal(s.cpuPercentOfCore, 11)
  assert.equal(s.cpuUpperPercentOfCore, 11)
})

test('a pid reused inside the window does not subtract the old process time', () => {
  const s = summarize([
    sample(0, [{ ...proc(7, 0, 'old', 0, 90), start: 'early' }]),
    sample(100, [{ ...proc(7, 0, 'new', 0, 2), start: 'late' }]),
  ])

  assert.equal(s.cpuPercentOfCore, 2)
})

test('a child born and reaped between samples is not a pass: its time shows up as the upper bound', () => {
  const s = summarize([
    sample(0, [proc(1, 0, 'parent', 0, 1)]),
    sample(10, [{ ...proc(1, 0, 'parent', 0, 1), childCpuSeconds: 2 }]),
  ])
  const opts = { ...PSS, windowSeconds: 10 }

  assert.equal(s.cpuPercentOfCore, 0)
  assert.equal(s.cpuUpperPercentOfCore, 20)
  assert.equal(verdict(s, BUDGET, opts).status, 'inconclusive')
})

test('a child seen and then reaped by a parent that stays keeps the upper bound known', () => {
  const s = summarize([
    sample(0, [proc(1, 0, 'parent', 0, 0), proc(2, 1, 'child', 0, 0)]),
    sample(50, [proc(1, 0, 'parent', 0, 0), proc(2, 1, 'child', 0, 1)]),
    sample(100, [{ ...proc(1, 0, 'parent', 0, 0), childCpuSeconds: 2 }]),
  ])

  assert.equal(s.cpuPercentOfCore, 1)
  assert.equal(s.cpuUpperPercentOfCore, 3)
  assert.equal(s.cpuExitedUncovered, 0)
})

test('a process that leaves with no tracked parent to reap it makes CPU unknown', () => {
  const s = summarize([
    sample(0, [proc(1, 0, 'root', 0, 0), proc(5, 99, 'orphan', 0, 0)]),
    sample(300, [proc(1, 0, 'root', 0, 0)]),
  ])

  assert.equal(s.cpuUpperPercentOfCore, null)
  assert.equal(verdict(s, BUDGET, PSS).status, 'inconclusive')
})

test('without reaped child time (macOS) CPU cannot pass, RSS under the budget still counts', () => {
  const rows = [{ ...proc(1, 0, 'a', 200 * MiB, 0), childCpuSeconds: null }]
  const s = summarize([sample(0, rows), sample(300, rows)])
  const rss = { ...PSS, metric: 'rss' }

  assert.deepEqual(verdict(s, BUDGET, rss).reasons, ['CPU of exited processes not fully accounted'])
  const busy = [{ ...proc(1, 0, 'a', 400 * MiB, 0), childCpuSeconds: null }]
  const hot = summarize([sample(0, busy), sample(300, [{ ...busy[0], cpuSeconds: 30 }])])

  assert.equal(verdict(hot, BUDGET, rss).status, 'fail')
})

test('passes at the limits only on a clean run', () => {
  const clean = {
    elapsedSeconds: 300,
    maxLagSeconds: 0.1,
    rootsLost: false,
    processesAtEnd: 3,
    memoryGapSamples: 0,
    memoryUnreadable: 0,
    memoryAvgMiB: 300,
    cpuPercentOfCore: 5,
    cpuUpperPercentOfCore: 5,
  }
  const status = (change) => verdict({ ...clean, ...change }, BUDGET, PSS).status

  assert.equal(status({}), 'pass')
  assert.equal(status({ cpuPercentOfCore: 5.01, cpuUpperPercentOfCore: 5.01 }), 'fail')
  assert.equal(status({ rootsLost: true }), 'inconclusive')
  assert.equal(status({ processesAtEnd: 0 }), 'inconclusive')
  assert.equal(status({ elapsedSeconds: 120 }), 'inconclusive')
  assert.equal(status({ maxLagSeconds: 6 }), 'inconclusive')
})

function fakeClock(readMs) {
  let ms = 0
  let reads = 0

  return {
    now: () => ms,
    wait: async (delay) => {
      ms += delay
    },
    reader: {
      read: () => {
        ms += readMs(reads++)

        return [proc(1, 0, 'app', MiB, 0)]
      },
    },
  }
}

test('samples on fixed deadlines even when each read takes time', async () => {
  const clock = fakeClock(() => 2000)
  const samples = await measure({
    ...clock,
    opts: { pids: [1], match: null, interval: 5 },
    windowSeconds: 10,
    selfPid: 999,
  })

  assert.deepEqual(
    samples.map((s) => s.t),
    [0, 5, 10],
  )
  assert.equal(summarize(samples).elapsedSeconds, 10)
})

test('a read slower than the interval shows up as lag and makes the run inconclusive', async () => {
  const clock = fakeClock((n) => (n === 1 ? 7000 : 0))
  const opts = { pids: [1], match: null, interval: 5 }
  const samples = await measure({ ...clock, opts, windowSeconds: 15, selfPid: 999 })
  const report = buildReport(samples, BUDGET, {
    metric: 'pss',
    windowSeconds: 15,
    intervalSeconds: 5,
  })

  assert.equal(report.status, 'inconclusive')
  assert.ok(report.reasons.includes('sampling fell behind its schedule'))
})

test('stops with an error when a requested root or name is not running', async () => {
  const clock = fakeClock(() => 0)

  await assert.rejects(
    measure({ ...clock, opts: { pids: [1, 2], match: null, interval: 5 }, windowSeconds: 5 }),
    /no process with pid 2/,
  )
  await assert.rejects(
    measure({ ...clock, opts: { pids: [], match: 'nope', interval: 5 }, windowSeconds: 5 }),
    /no process matches/,
  )
})

test('parses /proc stat, ps lines and CPU time formats', () => {
  const fields = [
    'S',
    '42',
    ...Array(9).fill('0'),
    '250',
    '150',
    '30',
    '20',
    ...Array(4).fill('0'),
    '987654',
  ]

  assert.deepEqual(parseProcStat(`1234 (Mexerica (Helper) x) ${fields.join(' ')}`, 100), {
    name: 'Mexerica (Helper) x',
    state: 'S',
    ppid: 42,
    cpuSeconds: 4,
    childCpuSeconds: 0.5,
    start: '987654',
  })
  assert.deepEqual(
    parsePsLine('  77    1  2048   0:01.50 Mon Dec 21 04:17:43 2026 /Applications/Mexerica Helper'),
    {
      pid: 77,
      ppid: 1,
      memKiB: 2048,
      cpuSeconds: 1.5,
      childCpuSeconds: null,
      start: 'Mon Dec 21 04:17:43 2026',
      name: 'Mexerica Helper',
    },
  )
  assert.equal(parsePss('Rss:     1964 kB\nPss:      285 kB\n'), 285)
  assert.equal(parsePss('Rss: 1 kB\n'), null)
  assert.equal(parsePsTime('01:02:03'), 3723)
  assert.equal(parsePsTime('2-00:00:10'), 172_810)
})

test('a missing clock tick rate is an error, never a guess', () => {
  assert.equal(
    ticksPerSecond(() => '100\n'),
    100,
  )
  assert.throws(() => ticksPerSecond(() => ''), /clock tick rate/)
})

test('needs a root or a name and rejects bad numbers', () => {
  assert.throws(() => parseArgs([]), /--pid <root> or --match/)
  assert.throws(() => parseArgs(['--pid', '0']), /positive integer/)
  assert.throws(() => parseArgs(['--pid']), /needs a value/)
  assert.throws(() => parseArgs(['--bogus']), /unknown option/)
  assert.deepEqual(
    parseArgs(['--pid', '10', '--pid', '11', '--window', '60', '--json']).pids,
    [10, 11],
  )
})

const SCRIPT = fileURLToPath(new URL('./measure-idle.mjs', import.meta.url))
const run = (args) =>
  new Promise((resolve) => {
    execFile(process.execPath, [SCRIPT, ...args], (error, stdout) =>
      resolve({ code: error?.code ?? 0, stdout }),
    )
  })

test(
  'the command prints whole JSON and a distinct code for each outcome',
  { skip: process.platform !== 'linux' },
  async () => {
    const idle = spawn('sleep', ['30'])

    try {
      const ok = await run([
        '--pid',
        String(idle.pid),
        '--window',
        '2',
        '--interval',
        '1',
        '--json',
      ])

      assert.equal(JSON.parse(ok.stdout).status, 'pass')
      assert.equal(ok.code, 0)
      const missing = await run(['--pid', '999999999', '--window', '1', '--json'])

      assert.equal(JSON.parse(missing.stdout).status, 'error')
      assert.equal(missing.code, 3)
    } finally {
      idle.kill()
    }
  },
)
