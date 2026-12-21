// The arithmetic behind measure-idle.mjs (MEP-1571), kept apart from /proc and ps so it runs on a synthetic table.
const KIB_PER_MIB = 1024

/** Same process across samples: the pid plus its start time, so a reused pid is a different process. */
export const identity = (row) => `${row.pid}:${row.start}`

/** Roots at the first sample: requested pids that exist, plus processes with exactly that name. `--match` only discovers, it never adds later instances. */
export function resolveRoots(rows, { pids = [], match = null }) {
  const byPid = new Map(rows.map((r) => [r.pid, r]))
  const missing = pids.filter((pid) => !byPid.has(pid))
  const roots = pids.flatMap((pid) => (byPid.has(pid) ? [identity(byPid.get(pid))] : []))

  if (match) for (const row of rows) if (row.name === match) roots.push(identity(row))

  return { roots: [...new Set(roots)], missing }
}

function descendants(seeds, children) {
  const out = new Map()
  const stack = [...seeds]

  while (stack.length > 0) {
    const row = stack.pop()

    if (out.has(row.pid)) continue
    out.set(row.pid, row)
    stack.push(...(children.get(row.pid) ?? []))
  }

  return out
}

const alive = (row) => row.state !== 'Z'

/** One sample: tracked processes (by identity, so reparenting keeps them) and descendants, minus the sampler. */
export function track(rows, { tracked, roots, exclude = [] }) {
  const readable = rows.filter((r) => r.ppid !== null)
  const children = new Map()

  for (const row of readable) {
    const list = children.get(row.ppid) ?? []

    list.push(row)
    children.set(row.ppid, list)
  }

  const excluded = descendants(
    readable.filter((r) => exclude.includes(r.pid)),
    children,
  )
  const selected = [
    ...descendants(
      readable.filter((r) => tracked.has(identity(r))),
      children,
    ).values(),
  ].filter((r) => !excluded.has(r.pid))
  const living = new Set(readable.filter(alive).map(identity))
  // A tracked pid with unreadable stat is a gap; a root that is gone or a zombie is lost.
  const trackedPids = new Set([...tracked].map((id) => Number(id.split(':')[0])))
  const statGaps = rows.filter((r) => r.ppid === null && trackedPids.has(r.pid)).length

  for (const row of selected) tracked.add(identity(row))

  return { rows: selected, statGaps, rootsLost: roots.some((id) => !living.has(id)) }
}

function observedCpuSeconds(samples) {
  const first = new Map()
  const last = new Map()

  for (const [index, sample] of samples.entries()) {
    for (const row of sample.rows) {
      if (!first.has(identity(row))) first.set(identity(row), { row, index })
      last.set(identity(row), row)
    }
  }

  let seconds = 0

  for (const [id, row] of last) {
    const start = first.get(id)

    seconds += Math.max(0, row.cpuSeconds - (start.index > 0 ? 0 : start.row.cpuSeconds))
  }

  return { seconds, seen: last.size }
}

/** Raw totals; round only for display. Memory sums what was readable and CPU what samples saw: both are lower bounds. */
export function summarize(samples) {
  if (samples.length < 2) throw new Error('need at least two samples')

  const elapsed = samples.at(-1).t - samples[0].t
  const unreadable = new Set()
  const names = new Map()
  let gapSamples = 0
  const memory = samples.map((sample) => {
    let sum = 0
    let gap = (sample.statGaps ?? 0) > 0

    for (const row of sample.rows) {
      names.set(row.name, (names.get(row.name) ?? new Set()).add(identity(row)))
      if (row.memKiB === null) {
        gap = true
        unreadable.add(identity(row))
      } else sum += row.memKiB
    }
    if (gap) gapSamples += 1

    return sum
  })
  const cpu = observedCpuSeconds(samples)

  return {
    elapsedSeconds: elapsed,
    samples: samples.length,
    maxLagSeconds: Math.max(...samples.map((s) => s.lag ?? 0)),
    rootsLost: samples.some((s) => s.rootsLost),
    processesSeen: cpu.seen,
    processesAtEnd: samples.at(-1).rows.filter(alive).length,
    memoryGapSamples: gapSamples,
    memoryUnreadable: unreadable.size,
    memoryAvgMiB: memory.reduce((a, b) => a + b, 0) / memory.length / KIB_PER_MIB,
    memoryPeakMiB: Math.max(...memory) / KIB_PER_MIB,
    cpuLowerBoundPercentOfCore: elapsed > 0 ? (cpu.seconds / elapsed) * 100 : 0,
    byName: [...names]
      .map(([name, ids]) => ({ name, count: ids.size }))
      .sort((a, b) => b.count - a.count),
  }
}

/** What keeps the samples from standing for the whole window. */
function windowGaps(summary, { windowSeconds, intervalSeconds }) {
  const slack = Math.min(1, intervalSeconds * 0.2)
  const out = []

  if (summary.processesAtEnd === 0) out.push('no measured process alive at the end of the window')
  if (summary.rootsLost) out.push('a root process exited or was replaced during the window')
  if (summary.elapsedSeconds < windowSeconds - slack) out.push('window ended early')
  if (summary.elapsedSeconds > windowSeconds + slack) out.push('window overran its length')
  if (summary.maxLagSeconds > slack) out.push('a sample ran late')
  if (summary.memoryGapSamples > 0) {
    out.push(`process data unreadable in ${summary.memoryGapSamples} samples`)
  }

  return out
}

function memoryVerdict(summary, budget, opts) {
  if (opts.metric === 'pss' && summary.memoryAvgMiB > budget.memoryMiB) {
    return {
      status: 'fail',
      reasons: [`memory ${precise(summary.memoryAvgMiB)} MiB > ${budget.memoryMiB} MiB`],
    }
  }

  const reasons = windowGaps(summary, opts)

  if (opts.metric !== 'pss' && summary.memoryAvgMiB > budget.memoryMiB) {
    reasons.push('RSS over the PSS budget; measure on Linux')
  }

  return reasons.length > 0 ? { status: 'inconclusive', reasons } : { status: 'pass', reasons }
}

/** Reading process tables cannot prove every descendant's CPU reached a counter, so CPU can only fail. */
function cpuVerdict(summary, budget) {
  if (summary.cpuLowerBoundPercentOfCore > budget.cpuPercentOfCore) {
    return {
      status: 'fail',
      reasons: [
        `CPU at least ${precise(summary.cpuLowerBoundPercentOfCore)}% > ${budget.cpuPercentOfCore}% of a core`,
      ],
    }
  }

  return { status: 'inconclusive', reasons: ['CPU is a lower bound and cannot prove the budget'] }
}

/** Fail on any proven excess; otherwise inconclusive, since CPU cannot pass. Each part keeps its own status. */
export function verdict(summary, budget, opts) {
  const memory = memoryVerdict(summary, budget, opts)
  const cpu = cpuVerdict(summary, budget)
  const failed = [memory, cpu].filter((part) => part.status === 'fail')
  const status = failed.length > 0 ? 'fail' : 'inconclusive'
  const reasons = (failed.length > 0 ? failed : [memory, cpu]).flatMap((part) => part.reasons)

  return { status, reasons, memory: memory.status, cpu: cpu.status }
}

/** Two decimals, for output only: comparisons use the raw values. */
export function display(n) {
  return n === null ? null : Math.round(n * 100) / 100
}

const precise = (n) => Number(n.toPrecision(7))
