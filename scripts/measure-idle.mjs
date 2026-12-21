#!/usr/bin/env node
// Idle footprint of a running Mexerica instance (MEP-1571): summed PSS and mean CPU of one
// process tree over a window, checked against measure-idle.budget.json. Read-only observer.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

import { selectTree, summarize, verdict } from './measure-idle-calc.mjs'

const BUDGET_FILE = new URL('./measure-idle.budget.json', import.meta.url)
const USAGE =
  'usage: measure-idle (--pid <root> ... | --match <name>) [--window 300] [--interval 5] [--json]'

/** Command-line options; throws on anything it does not understand. */
export function parseArgs(argv) {
  const opts = { pids: [], match: null, window: null, interval: 5, json: false }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const value = () => {
      if (i + 1 >= argv.length) throw new Error(`${arg} needs a value`)
      i += 1

      return argv[i]
    }

    if (arg === '--json') opts.json = true
    else if (arg === '--pid') opts.pids.push(positiveInt(value(), arg))
    else if (arg === '--match') opts.match = new RegExp(value(), 'i')
    else if (arg === '--window') opts.window = positiveInt(value(), arg)
    else if (arg === '--interval') opts.interval = positiveInt(value(), arg)
    else throw new Error(`unknown option ${arg}`)
  }
  if (opts.pids.length === 0 && !opts.match) throw new Error('pass --pid <root> or --match <name>')

  return opts
}

function positiveInt(raw, name) {
  const n = Number(raw)

  if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} must be a positive integer`)

  return n
}

/** Parses one `/proc/<pid>/stat` line: the name sits in parentheses and may itself contain spaces. */
export function parseProcStat(text, ticksPerSecond) {
  const close = text.lastIndexOf(')')
  const name = text.slice(text.indexOf('(') + 1, close)
  const fields = text.slice(close + 2).split(' ')

  return {
    name,
    ppid: Number(fields[1]),
    cpuSeconds: (Number(fields[11]) + Number(fields[12])) / ticksPerSecond,
    start: fields[19],
  }
}

/** The `Pss:` line of `/proc/<pid>/smaps_rollup`, in KiB. */
export function parsePss(text) {
  const line = /^Pss:\s+(\d+) kB$/m.exec(text)

  return line ? Number(line[1]) : null
}

/** `[[dd-]hh:]mm:ss[.cc]` from `ps -o time` to seconds. */
export function parsePsTime(raw) {
  const [days, rest] = raw.includes('-') ? raw.split('-') : ['0', raw]
  const parts = rest.split(':').map(Number)

  while (parts.length < 3) parts.unshift(0)

  return Number(days) * 86_400 + parts[0] * 3600 + parts[1] * 60 + parts[2]
}

function readPss(pid) {
  try {
    return parsePss(readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'))
  } catch {
    return null
  }
}

function readLinux(ticksPerSecond) {
  const rows = []

  for (const entry of readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue
    try {
      const stat = parseProcStat(readFileSync(`/proc/${entry}/stat`, 'utf8'), ticksPerSecond)

      rows.push({ pid: Number(entry), ...stat, memKiB: readPss(entry) })
    } catch {
      continue
    }
  }

  return rows
}

function readPs() {
  const out = execFileSync('ps', ['-axo', 'pid=,ppid=,rss=,time=,comm='], { encoding: 'utf8' })

  return out
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter((f) => f.length >= 5)
    .map(([pid, ppid, rss, time, ...comm]) => ({
      pid: Number(pid),
      ppid: Number(ppid),
      memKiB: Number(rss),
      cpuSeconds: parsePsTime(time),
      name: basename(comm.join(' ')),
    }))
}

function platformReader() {
  if (process.platform === 'linux') {
    const ticks = Number(execFileSync('getconf', ['CLK_TCK'], { encoding: 'utf8' }).trim()) || 100

    return { metric: 'pss', read: () => readLinux(ticks) }
  }
  if (process.platform === 'darwin') return { metric: 'rss', read: readPs }

  return null
}

async function main() {
  let opts

  try {
    opts = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(`measure-idle: ${error.message}\n${USAGE}`)
    process.exit(2)
  }

  const reader = platformReader()

  if (!reader) {
    console.error(`measure-idle: ${process.platform} is not supported (Linux and macOS only)`)
    process.exit(2)
  }

  const budget = JSON.parse(readFileSync(BUDGET_FILE, 'utf8'))
  const windowSeconds = opts.window ?? budget.windowSeconds
  const samples = []
  const started = performance.now()
  let measuredRoots = opts.pids

  for (;;) {
    const t = (performance.now() - started) / 1000
    const rows = reader.read()
    const pids = selectTree(rows, {
      roots: measuredRoots,
      match: opts.match,
      exclude: [process.pid],
    })

    if (samples.length === 0) measuredRoots = [...pids]
    samples.push({ t, rows: rows.filter((r) => pids.has(r.pid)) })
    if (t >= windowSeconds) break
    await sleep(Math.min(opts.interval, windowSeconds - t) * 1000)
  }

  const summary = summarize(samples)
  const result = verdict(summary, budget, { metric: reader.metric, windowSeconds })
  const report = {
    status: result.status,
    reasons: result.reasons,
    platform: process.platform,
    memoryMetric: reader.metric,
    windowSeconds,
    intervalSeconds: opts.interval,
    budget: { memoryMiB: budget.memoryMiB, cpuPercentOfCore: budget.cpuPercentOfCore },
    ...summary,
  }

  if (opts.json) console.log(JSON.stringify(report, null, 2))
  else printReport(report)
  process.exit({ pass: 0, fail: 1 }[report.status] ?? 2)
}

function printReport(r) {
  console.log(
    `Idle footprint over ${r.elapsedSeconds.toFixed(0)} s (${r.samples} samples, ${r.platform})`,
  )
  console.log(
    `  memory (${r.memoryMetric.toUpperCase()}): avg ${r.memoryAvgMiB} MiB, peak ${r.memoryPeakMiB} MiB / budget ${r.budget.memoryMiB} MiB`,
  )
  console.log(`  CPU: ${r.cpuPercentOfCore}% of one core / budget ${r.budget.cpuPercentOfCore}%`)
  console.log(`  processes: ${r.processesAtEnd} at the end, ${r.processesSeen} seen`)
  for (const { name, count } of r.byName) console.log(`    ${count} × ${name}`)
  const why = r.reasons.length > 0 ? `: ${r.reasons.join('; ')}` : ''

  console.log(`${r.status.toUpperCase()}${why}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
