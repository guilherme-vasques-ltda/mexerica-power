import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { resolveRoots, selectMembers, summarize, track, verdict } from './measure-idle-calc.mjs'
import {
  cgroupContains,
  cgroupReader,
  parseCgroupCpu,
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

  assert.deepEqual(verdict(s, BUDGET, PSS).reasons, ['memory 300.0049 MiB > 300 MiB'])
  assert.equal(buildReport([sample(0, rows), sample(300, rows)], BUDGET, PSS).memoryAvgMiB, 300)
})

test('CPU is the time samples saw inside the window over the wall time, born processes from zero', () => {
  const s = summarize([
    sample(0, [proc(1, 0, 'a', 0, 100), proc(2, 1, 'b', 0, 40)]),
    sample(50, [proc(1, 0, 'a', 0, 103), proc(2, 1, 'b', 0, 41), proc(3, 1, 'born', 0, 1)]),
    sample(100, [proc(1, 0, 'a', 0, 106), proc(2, 1, 'b', 0, 43), proc(3, 1, 'born', 0, 2)]),
  ])

  assert.equal(s.cpuPercentOfCore, 11)
})

test('a pid reused inside the window does not subtract the old process time', () => {
  const s = summarize([
    sample(0, [{ ...proc(7, 0, 'old', 0, 90), start: 'early' }]),
    sample(100, [{ ...proc(7, 0, 'new', 0, 2), start: 'late' }]),
  ])

  assert.equal(s.cpuPercentOfCore, 2)
})

test('CPU under the budget is never a pass: unseen descendants may have used more', () => {
  // A grandchild reparented out of the tree, or a child born and reaped between samples, leaves no trace here.
  const rows = [proc(1, 0, 'root', 10 * MiB, 0)]
  const s = summarize([sample(0, rows), sample(300, rows)])
  const result = verdict(s, BUDGET, PSS)

  assert.equal(s.cpuPercentOfCore, 0)
  assert.equal(result.memory, 'pass')
  assert.equal(result.cpu, 'inconclusive')
  assert.equal(result.status, 'inconclusive')
  assert.deepEqual(result.reasons, ['CPU is a lower bound and cannot prove the budget'])
})

test('CPU over the budget from what samples saw is a failure', () => {
  const s = summarize([sample(0, [proc(1, 0, 'a', 0, 0)]), sample(100, [proc(1, 0, 'a', 0, 6)])])

  assert.equal(verdict(s, BUDGET, { ...PSS, windowSeconds: 100 }).cpu, 'fail')
})

test('a tracked process whose stat cannot be read is a gap, not silence', () => {
  const state = start(TABLE, { pids: [100] })

  track(TABLE, state)
  const later = TABLE.map((r) => (r.pid === 101 ? { pid: 101, ppid: null } : r))
  const next = track(later, state)

  assert.equal(next.statGaps, 1)
  const s = summarize([
    sample(0, [proc(100, 1, 'm', MiB, 0)]),
    sample(300, next.rows, { statGaps: 1 }),
  ])

  assert.equal(s.memoryGapSamples, 1)
  assert.equal(verdict(s, BUDGET, PSS).memory, 'inconclusive')
})

test('a root that became a zombie is lost and not alive', () => {
  const state = start(TABLE, { pids: [100] })

  track(TABLE, state)
  const later = TABLE.map((r) => (r.pid === 100 ? { ...r, state: 'Z', memKiB: 0 } : r))
  const next = track(later, state)

  assert.equal(next.rootsLost, true)
  const s = summarize([
    sample(0, [proc(100, 1, 'm', MiB, 0)]),
    sample(300, [later[1]], { rootsLost: true }),
  ])

  assert.equal(s.processesAtEnd, 0)
  assert.equal(verdict(s, BUDGET, PSS).memory, 'inconclusive')
})

test('RSS under the budget is a memory pass on macOS, over it is inconclusive', () => {
  const rss = { ...PSS, metric: 'rss' }
  const low = [proc(1, 0, 'a', 200 * MiB, 0)]
  const high = [proc(1, 0, 'a', 400 * MiB, 0)]

  assert.equal(verdict(summarize([sample(0, low), sample(300, low)]), BUDGET, rss).memory, 'pass')
  assert.equal(
    verdict(summarize([sample(0, high), sample(300, high)]), BUDGET, rss).memory,
    'inconclusive',
  )
})

test('memory passes at the limit only on a clean, on-time window', () => {
  const clean = {
    elapsedSeconds: 300,
    maxLagSeconds: 0.05,
    rootsLost: false,
    processesAtEnd: 3,
    memoryGapSamples: 0,
    memoryUnreadable: 0,
    memoryAvgMiB: 300,
    cpuPercentOfCore: 0,
  }
  const memory = (change) => verdict({ ...clean, ...change }, BUDGET, PSS).memory

  assert.equal(memory({}), 'pass')
  assert.equal(memory({ memoryAvgMiB: 300.01 }), 'fail')
  assert.equal(memory({ rootsLost: true }), 'inconclusive')
  assert.equal(memory({ processesAtEnd: 0 }), 'inconclusive')
  assert.equal(memory({ elapsedSeconds: 120 }), 'inconclusive')
  assert.equal(memory({ elapsedSeconds: 304 }), 'inconclusive')
  assert.equal(memory({ maxLagSeconds: 2 }), 'inconclusive')
})

const member = (t, rows, cpu) => ({ t, lag: 0, cgroupCpuSeconds: cpu, ...selectMembers(rows) })

test('in a cgroup, CPU of processes that already exited counts and can fail the budget', () => {
  // The cgroup charged 0.6 s while no sampled process showed any: a child born and gone between samples.
  const rows = [proc(1, 0, 'app', 10 * MiB, 0)]
  const s = summarize([member(0, rows, 0), member(5, rows, 0.3), member(10, rows, 0.6)])
  const result = verdict(s, BUDGET, { ...PSS, windowSeconds: 10 })

  assert.equal(s.cpuCoverage, 'cgroup')
  assert.equal(s.cpuPercentOfCore, 6)
  assert.equal(result.cpu, 'fail')
  assert.deepEqual(result.reasons, ['CPU 6% > 5% of a core'])
})

test('in a cgroup, a clean window under budget passes both parts', () => {
  const rows = [proc(1, 0, 'app', 200 * MiB, 0), proc(2, 1, 'helper', 50 * MiB, 0)]
  const s = summarize([member(0, rows, 50), member(150, rows, 51), member(300, rows, 52)])

  assert.deepEqual(verdict(s, BUDGET, PSS), {
    status: 'pass',
    reasons: [],
    memory: 'pass',
    cpu: 'pass',
  })
})

test('in a cgroup, a member whose stat cannot be read keeps memory inconclusive, and lateness CPU too', () => {
  const rows = [proc(1, 0, 'app', 10 * MiB, 0), { pid: 9, ppid: null }]
  const gap = summarize([member(0, rows, 0), member(300, rows, 0)])

  assert.equal(gap.memoryGapSamples, 2)
  assert.equal(verdict(gap, BUDGET, PSS).memory, 'inconclusive')
  assert.equal(verdict(gap, BUDGET, PSS).cpu, 'pass')
  const late = summarize([
    member(0, rows.slice(0, 1), 0),
    { ...member(304, rows.slice(0, 1), 0), lag: 4 },
  ])

  assert.equal(verdict(late, BUDGET, PSS).cpu, 'inconclusive')
})

test('refuses to sample from inside the cgroup it measures', () => {
  assert.equal(cgroupContains('/sys/fs/cgroup/a/b', '/sys/fs/cgroup/a/b'), true)
  assert.equal(cgroupContains('/sys/fs/cgroup/a', '/sys/fs/cgroup/a/b/c'), true)
  assert.equal(cgroupContains('/sys/fs/cgroup/a/b', '/sys/fs/cgroup/a/bc'), false)
  assert.throws(() => cgroupReader('/sys/fs/cgroup/a', '0::/a/b\n'), /outside the measured cgroup/)
  assert.equal(parseCgroupCpu('usage_usec 1500000\nuser_usec 1\n'), 1.5)
  assert.throws(() => parseCgroupCpu('user_usec 1\n'), /usage_usec/)
})

test('samples a cgroup reader on the same deadlines', async () => {
  const clock = fakeClock(() => 0)
  let cpu = 0
  const reader = {
    read: () => {
      cpu += 0.01

      return { rows: [proc(1, 0, 'app', MiB, 0)], cgroupCpuSeconds: cpu }
    },
  }
  const samples = await measure({
    ...clock,
    reader,
    opts: { pids: [], match: null, cgroup: '/x', interval: 5 },
    windowSeconds: 10,
    selfPid: 999,
  })

  assert.equal(summarize(samples).cpuCoverage, 'cgroup')
  assert.ok(Math.abs(summarize(samples).cpuPercentOfCore - 0.2) < 1e-9)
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
  assert.ok(report.reasons.includes('a sample ran late'))
})

test('a late last sample that stretches the window is not a clean window', async () => {
  const clock = fakeClock((n) => (n === 1 ? 9000 : 0))
  const opts = { pids: [1], match: null, interval: 5 }
  const samples = await measure({ ...clock, opts, windowSeconds: 10, selfPid: 999 })
  const report = buildReport(samples, BUDGET, {
    metric: 'pss',
    windowSeconds: 10,
    intervalSeconds: 5,
  })

  assert.deepEqual(
    samples.map((s) => s.t),
    [0, 5, 14],
  )
  assert.equal(report.memoryStatus, 'inconclusive')
  assert.ok(report.reasons.includes('window overran its length'))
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
    start: '987654',
  })
  assert.deepEqual(
    parsePsLine('  77    1  2048   0:01.50 Mon Dec 21 04:17:43 2026 /Applications/Mexerica Helper'),
    {
      pid: 77,
      ppid: 1,
      memKiB: 2048,
      cpuSeconds: 1.5,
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
  assert.throws(() => parseArgs([]), /--cgroup <dir>, --pid <root> or --match/)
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

      assert.equal(JSON.parse(ok.stdout).memoryStatus, 'pass')
      assert.equal(JSON.parse(ok.stdout).cpuStatus, 'inconclusive')
      assert.equal(ok.code, 2)
      const missing = await run(['--pid', '999999999', '--window', '1', '--json'])

      assert.equal(JSON.parse(missing.stdout).status, 'error')
      assert.equal(missing.code, 3)
      const bad = await run(['--pid', '0', '--json'])

      assert.equal(JSON.parse(bad.stdout).status, 'error')
      assert.equal(bad.code, 3)
    } finally {
      idle.kill()
    }
  },
)
