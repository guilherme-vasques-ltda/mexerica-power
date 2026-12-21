// The arithmetic behind measure-idle.mjs (MEP-1571), kept apart from /proc and ps so it runs on a synthetic table.
const KIB_PER_MIB = 1024

/** The pids in the measured set: roots (or name matches) and every descendant, minus the sampler's own tree. */
export function selectTree(rows, { roots = [], match = null, exclude = [] }) {
  const children = new Map()

  for (const row of rows) {
    const list = children.get(row.ppid) ?? []

    list.push(row.pid)
    children.set(row.ppid, list)
  }

  const collect = (start) => {
    const out = new Set()
    const stack = [...start]

    while (stack.length > 0) {
      const pid = stack.pop()

      if (out.has(pid)) continue
      out.add(pid)
      stack.push(...(children.get(pid) ?? []))
    }

    return out
  }
  const present = new Set(rows.map((r) => r.pid))
  const seeds = roots.filter((pid) => present.has(pid))

  if (match) for (const row of rows) if (match.test(row.name)) seeds.push(row.pid)

  const skipped = collect(exclude)

  return new Set([...collect(seeds)].filter((pid) => !skipped.has(pid)))
}

/** Same process across samples: the pid plus its start time, so a reused pid counts as a new process. */
function identity(row) {
  return `${row.pid}:${row.start ?? ''}`
}

/** Memory: per-sample sum (PSS already splits shared pages), averaged and peaked. CPU: time used inside the window over wall time. */
export function summarize(samples) {
  if (samples.length < 2) throw new Error('need at least two samples')

  const first = samples[0]
  const last = samples.at(-1)
  const elapsed = last.t - first.t
  const startCpu = new Map(first.rows.map((r) => [identity(r), r.cpuSeconds]))
  const lastCpu = new Map()
  const names = new Map()
  const memory = samples.map((s) => s.rows.reduce((sum, r) => sum + (r.memKiB ?? 0), 0))

  for (const sample of samples) {
    for (const row of sample.rows) {
      lastCpu.set(identity(row), row.cpuSeconds)
      names.set(row.name, (names.get(row.name) ?? new Set()).add(identity(row)))
    }
  }

  let cpuSeconds = 0

  // Born after the first sample: all its CPU is inside the window. Exited: keeps its last reading.
  for (const [key, cpu] of lastCpu) cpuSeconds += Math.max(0, cpu - (startCpu.get(key) ?? 0))

  return {
    elapsedSeconds: round(elapsed),
    samples: samples.length,
    processesSeen: lastCpu.size,
    processesAtEnd: last.rows.length,
    memoryUnreadable: last.rows.filter((r) => r.memKiB === null).length,
    memoryAvgMiB: round(memory.reduce((a, b) => a + b, 0) / memory.length / KIB_PER_MIB),
    memoryPeakMiB: round(Math.max(...memory) / KIB_PER_MIB),
    cpuPercentOfCore: elapsed > 0 ? round((cpuSeconds / elapsed) * 100) : 0,
    byName: [...names]
      .map(([name, ids]) => ({ name, count: ids.size }))
      .sort((a, b) => b.count - a.count),
  }
}

const round = (n) => Math.round(n * 100) / 100

/** Memory is checked on the average. RSS only overcounts PSS: an RSS pass proves the PSS pass, an RSS miss proves nothing. */
export function verdict(summary, budget, { metric, windowSeconds }) {
  const reasons = []
  let inconclusive = false

  if (summary.processesAtEnd === 0)
    reasons.push('no measured process alive at the end of the window')
  if (summary.elapsedSeconds < windowSeconds * 0.95) reasons.push('window ended early')
  if (summary.cpuPercentOfCore > budget.cpuPercentOfCore) {
    reasons.push(`CPU ${summary.cpuPercentOfCore}% > ${budget.cpuPercentOfCore}% of a core`)
  }
  if (summary.memoryAvgMiB > budget.memoryMiB) {
    if (metric === 'pss')
      reasons.push(`memory ${summary.memoryAvgMiB} MiB > ${budget.memoryMiB} MiB`)
    else inconclusive = true
  }

  if (reasons.length > 0) return { status: 'fail', reasons }
  if (summary.memoryUnreadable > 0) {
    return {
      status: 'inconclusive',
      reasons: [`memory of ${summary.memoryUnreadable} processes unreadable`],
    }
  }
  if (inconclusive)
    return { status: 'inconclusive', reasons: ['RSS over the PSS budget; measure on Linux'] }

  return { status: 'pass', reasons: [] }
}
