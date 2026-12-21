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

/** One sample: tracked processes (by identity, so reparenting keeps them) and their descendants, minus the sampler. */
export function track(rows, { tracked, roots, exclude = [] }) {
  const children = new Map()

  for (const row of rows) {
    const list = children.get(row.ppid) ?? []

    list.push(row)
    children.set(row.ppid, list)
  }

  const excluded = descendants(
    rows.filter((r) => exclude.includes(r.pid)),
    children,
  )
  const selected = [
    ...descendants(
      rows.filter((r) => tracked.has(identity(r))),
      children,
    ).values(),
  ].filter((r) => !excluded.has(r.pid))
  const present = new Set(rows.map(identity))

  for (const row of selected) tracked.add(identity(row))

  return { rows: selected, rootsLost: roots.some((id) => !present.has(id)) }
}

function cpuAccount(samples) {
  const first = new Map()
  const last = new Map()

  for (const [index, sample] of samples.entries()) {
    for (const row of sample.rows) {
      if (!first.has(identity(row))) first.set(identity(row), { row, index })
      last.set(identity(row), { row, index })
    }
  }

  const end = samples.at(-1)
  const alive = new Set(end.rows.map(identity))
  let seconds = 0
  let reaped = 0
  let uncovered = 0
  let childAccounting = true

  for (const [id, { row, index }] of last) {
    const born = first.get(id).index > 0
    const base = born ? { cpuSeconds: 0, childCpuSeconds: 0 } : first.get(id).row

    seconds += Math.max(0, row.cpuSeconds - base.cpuSeconds)
    if (row.childCpuSeconds === null || row.childCpuSeconds === undefined) childAccounting = false
    else reaped += Math.max(0, row.childCpuSeconds - base.childCpuSeconds)
    if (alive.has(id)) continue

    // Gone before the end: its CPU after the last reading reaches a tracked parent's reaped-children time only if that parent stayed.
    const parent = samples[index].rows.find((r) => r.pid === row.ppid)

    if (!parent || !alive.has(identity(parent))) uncovered += 1
  }

  return { seconds, reaped, uncovered, childAccounting, seen: last.size }
}

/** Raw totals; round only for display. Unreadable memory and exited processes make memory and CPU lower bounds. */
export function summarize(samples) {
  if (samples.length < 2) throw new Error('need at least two samples')

  const elapsed = samples.at(-1).t - samples[0].t
  const unreadable = new Set()
  const names = new Map()
  let gapSamples = 0
  const memory = samples.map((sample) => {
    let sum = 0
    let gap = false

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
  const cpu = cpuAccount(samples)
  const upperKnown = cpu.childAccounting && cpu.uncovered === 0

  return {
    elapsedSeconds: elapsed,
    samples: samples.length,
    maxLagSeconds: Math.max(...samples.map((s) => s.lag ?? 0)),
    rootsLost: samples.some((s) => s.rootsLost),
    processesSeen: cpu.seen,
    processesAtEnd: samples.at(-1).rows.length,
    memoryGapSamples: gapSamples,
    memoryUnreadable: unreadable.size,
    memoryAvgMiB: memory.reduce((a, b) => a + b, 0) / memory.length / KIB_PER_MIB,
    memoryPeakMiB: Math.max(...memory) / KIB_PER_MIB,
    cpuPercentOfCore: elapsed > 0 ? (cpu.seconds / elapsed) * 100 : 0,
    cpuUpperPercentOfCore:
      upperKnown && elapsed > 0 ? ((cpu.seconds + cpu.reaped) / elapsed) * 100 : null,
    cpuExitedUncovered: cpu.uncovered,
    byName: [...names]
      .map(([name, ids]) => ({ name, count: ids.size }))
      .sort((a, b) => b.count - a.count),
  }
}

function gaps(summary, budget, { metric, windowSeconds, intervalSeconds }) {
  const out = []

  if (summary.processesAtEnd === 0) out.push('no measured process alive at the end of the window')
  if (summary.rootsLost) out.push('a root process exited or was replaced during the window')
  if (summary.elapsedSeconds < windowSeconds - intervalSeconds / 2) out.push('window ended early')
  if (summary.maxLagSeconds > intervalSeconds) out.push('sampling fell behind its schedule')
  if (summary.memoryGapSamples > 0) {
    out.push(
      `memory of ${summary.memoryUnreadable} processes unreadable in ${summary.memoryGapSamples} samples`,
    )
  }
  if (metric !== 'pss' && summary.memoryAvgMiB > budget.memoryMiB)
    out.push('RSS over the PSS budget; measure on Linux')
  if (summary.cpuUpperPercentOfCore === null)
    out.push('CPU of exited processes not fully accounted')
  else if (summary.cpuUpperPercentOfCore > budget.cpuPercentOfCore) {
    out.push('CPU over budget only if reaped child time fell inside the window')
  }

  return out
}

/** Fail only on a proven excess (lower bounds over budget); pass only when nothing weakens the run; otherwise inconclusive. */
export function verdict(summary, budget, opts) {
  const reasons = []

  if (summary.cpuPercentOfCore > budget.cpuPercentOfCore) {
    reasons.push(
      `CPU ${precise(summary.cpuPercentOfCore)}% > ${budget.cpuPercentOfCore}% of a core`,
    )
  }
  if (opts.metric === 'pss' && summary.memoryAvgMiB > budget.memoryMiB) {
    reasons.push(`memory ${precise(summary.memoryAvgMiB)} MiB > ${budget.memoryMiB} MiB`)
  }
  if (reasons.length > 0) return { status: 'fail', reasons }

  const missing = gaps(summary, budget, opts)

  return missing.length > 0
    ? { status: 'inconclusive', reasons: missing }
    : { status: 'pass', reasons: [] }
}

/** Two decimals, for output only: comparisons use the raw values. */
export function display(n) {
  return n === null ? null : Math.round(n * 100) / 100
}

const precise = (n) => Number(n.toPrecision(7))
