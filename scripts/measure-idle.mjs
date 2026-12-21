#!/usr/bin/env node
// Idle footprint of a running Mexerica instance (MEP-1571): summed PSS and mean CPU of one
// process tree over a window, checked against measure-idle.budget.json. Read-only observer.
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

import {
  display,
  resolveRoots,
  selectMembers,
  summarize,
  track,
  verdict,
} from './measure-idle-calc.mjs'
import { cgroupReader, platformReader } from './measure-idle-read.mjs'

const BUDGET_FILE = new URL('./measure-idle.budget.json', import.meta.url)
const USAGE =
  'usage: measure-idle (--cgroup <dir> | --pid <root> ... | --match <name>) [--window 300] [--interval 5] [--json]'
const EXIT = { pass: 0, fail: 1, inconclusive: 2, error: 3 }

/** Command-line options; throws on anything it does not understand. */
export function parseArgs(argv) {
  const opts = { pids: [], match: null, cgroup: null, window: null, interval: 5, json: false }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const value = () => {
      if (i + 1 >= argv.length) throw new Error(`${arg} needs a value`)
      i += 1

      return argv[i]
    }

    if (arg === '--json') opts.json = true
    else if (arg === '--pid') opts.pids.push(positiveInt(value(), arg))
    else if (arg === '--match') opts.match = value()
    else if (arg === '--cgroup') opts.cgroup = value()
    else if (arg === '--window') opts.window = positiveInt(value(), arg)
    else if (arg === '--interval') opts.interval = positiveInt(value(), arg)
    else throw new Error(`unknown option ${arg}`)
  }
  if (opts.pids.length === 0 && !opts.match && !opts.cgroup) {
    throw new Error('pass --cgroup <dir>, --pid <root> or --match <name>')
  }

  return opts
}

function positiveInt(raw, name) {
  const n = Number(raw)

  if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} must be a positive integer`)

  return n
}

/** Samples on fixed monotonic deadlines (0, interval … window): a slow read delays one sample, not the rest. */
export async function measure({
  reader,
  opts,
  windowSeconds,
  selfPid,
  now = () => performance.now(),
  wait = sleep,
}) {
  const started = now()
  const elapsed = () => (now() - started) / 1000
  const steps = Math.ceil(windowSeconds / opts.interval)
  const tracked = new Set()
  const samples = []
  let roots = null

  for (let step = 0; step <= steps; step++) {
    const deadline = Math.min(step * opts.interval, windowSeconds)
    const ahead = deadline - elapsed()

    if (ahead > 0) await wait(ahead * 1000)
    const t = elapsed()
    const read = reader.read()

    if (!Array.isArray(read)) {
      samples.push({
        t,
        lag: elapsed() - deadline,
        cgroupCpuSeconds: read.cgroupCpuSeconds,
        ...selectMembers(read.rows),
      })
      continue
    }
    const rows = read

    if (!roots) {
      const found = resolveRoots(rows, { pids: opts.pids, match: opts.match })

      if (found.missing.length > 0)
        throw new Error(`no process with pid ${found.missing.join(', ')}`)
      if (found.roots.length === 0) throw new Error('no process matches --match')
      roots = found.roots
      for (const id of roots) tracked.add(id)
    }
    samples.push({
      t,
      lag: elapsed() - deadline,
      ...track(rows, { tracked, roots, exclude: [selfPid] }),
    })
  }

  return samples
}

/** The report for one run; numbers rounded here only. */
export function buildReport(samples, budget, { metric, windowSeconds, intervalSeconds, platform }) {
  const summary = summarize(samples)
  const result = verdict(summary, budget, { metric, windowSeconds, intervalSeconds })
  const rounded = Object.fromEntries(
    Object.entries(summary).map(([key, value]) => [
      key,
      typeof value === 'number' ? display(value) : value,
    ]),
  )

  return {
    status: result.status,
    memoryStatus: result.memory,
    cpuStatus: result.cpu,
    reasons: result.reasons,
    platform,
    memoryMetric: metric,
    windowSeconds,
    intervalSeconds,
    budget: { memoryMiB: budget.memoryMiB, cpuPercentOfCore: budget.cpuPercentOfCore },
    ...rounded,
  }
}

function readable(r) {
  return [
    `Idle footprint over ${r.elapsedSeconds} s (${r.samples} samples, ${r.platform})`,
    `  memory (${r.memoryMetric.toUpperCase()}, ${r.memoryStatus}): avg ${r.memoryAvgMiB} MiB, peak ${r.memoryPeakMiB} MiB / budget ${r.budget.memoryMiB} MiB`,
    `  CPU (${r.cpuCoverage}, ${r.cpuStatus}): ${r.cpuPercentOfCore}% of one core / budget ${r.budget.cpuPercentOfCore}%`,
    `  processes: ${r.processesAtEnd} at the end, ${r.processesSeen} seen`,
    ...r.byName.map(({ name, count }) => `    ${count} × ${name}`),
    `${r.status.toUpperCase()}${r.reasons.length > 0 ? ': ' : ''}${r.reasons.join('; ')}`,
  ].join('\n')
}

/** Writes and waits for the flush: exiting right after a write to a pipe can cut the output short. */
function emit(stream, text) {
  return new Promise((resolve) => stream.write(`${text}\n`, resolve))
}

async function main() {
  let opts

  try {
    opts = parseArgs(process.argv.slice(2))
  } catch (error) {
    if (process.argv.includes('--json')) {
      await emit(
        process.stdout,
        JSON.stringify({ status: 'error', reasons: [error.message] }, null, 2),
      )
    }
    await emit(process.stderr, `measure-idle: ${error.message}\n${USAGE}`)

    return EXIT.error
  }

  let report

  try {
    const reader = opts.cgroup ? cgroupReader(opts.cgroup) : platformReader()
    const budget = JSON.parse(readFileSync(BUDGET_FILE, 'utf8'))
    const windowSeconds = opts.window ?? budget.windowSeconds
    const samples = await measure({ reader, opts, windowSeconds, selfPid: process.pid })

    report = buildReport(samples, budget, {
      metric: reader.metric,
      windowSeconds,
      intervalSeconds: opts.interval,
      platform: process.platform,
    })
  } catch (error) {
    report = { status: 'error', reasons: [error.message], platform: process.platform }
  }

  if (opts.json) await emit(process.stdout, JSON.stringify(report, null, 2))
  else if (report.status === 'error')
    await emit(process.stderr, `measure-idle: ${report.reasons[0]}`)
  else await emit(process.stdout, readable(report))

  return EXIT[report.status]
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main()
}
