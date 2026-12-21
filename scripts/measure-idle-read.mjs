// How measure-idle.mjs (MEP-1571) reads processes: /proc on Linux, ps on macOS. Read-only.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { basename } from 'node:path'

/** Parses one `/proc/<pid>/stat` line: the name sits in parentheses and may itself contain spaces. */
export function parseProcStat(text, ticksPerSecond) {
  const close = text.lastIndexOf(')')
  const name = text.slice(text.indexOf('(') + 1, close)
  const fields = text.slice(close + 2).split(' ')

  return {
    name,
    state: fields[0],
    ppid: Number(fields[1]),
    cpuSeconds: (Number(fields[11]) + Number(fields[12])) / ticksPerSecond,
    childCpuSeconds: (Number(fields[13]) + Number(fields[14])) / ticksPerSecond,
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

/** One line of `ps -o pid=,ppid=,rss=,time=,lstart=,comm=` (C locale: lstart is five words). macOS reports no reaped child time. */
export function parsePsLine(line) {
  const f = line.trim().split(/\s+/)

  if (f.length < 10) return null

  return {
    pid: Number(f[0]),
    ppid: Number(f[1]),
    memKiB: Number(f[2]),
    cpuSeconds: parsePsTime(f[3]),
    childCpuSeconds: null,
    start: f.slice(4, 9).join(' '),
    name: basename(f.slice(9).join(' ')),
  }
}

/** Clock ticks per second; throws instead of guessing, since a wrong value scales every CPU number. */
export function ticksPerSecond(
  run = () => execFileSync('getconf', ['CLK_TCK'], { encoding: 'utf8' }),
) {
  const ticks = Number(String(run()).trim())

  if (!Number.isInteger(ticks) || ticks <= 0)
    throw new Error('could not read the clock tick rate (getconf CLK_TCK)')

  return ticks
}

function readPss(pid) {
  try {
    return parsePss(readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'))
  } catch {
    return null
  }
}

function readLinux(ticks) {
  const rows = []

  for (const entry of readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue
    let stat

    try {
      stat = parseProcStat(readFileSync(`/proc/${entry}/stat`, 'utf8'), ticks)
    } catch {
      continue
    }
    // A zombie has already given its memory back; only its reaped CPU time is left.
    rows.push({ pid: Number(entry), ...stat, memKiB: stat.state === 'Z' ? 0 : readPss(entry) })
  }

  return rows
}

function readPs() {
  const out = execFileSync('ps', ['-axo', 'pid=,ppid=,rss=,time=,lstart=,comm='], {
    encoding: 'utf8',
    env: { ...process.env, LC_ALL: 'C' },
  })

  return out.split('\n').flatMap((line) => parsePsLine(line) ?? [])
}

/** The reader for this platform; throws when it cannot measure here. */
export function platformReader(platform = process.platform) {
  if (platform === 'linux') {
    const ticks = ticksPerSecond()

    return { metric: 'pss', read: () => readLinux(ticks) }
  }
  if (platform === 'darwin') return { metric: 'rss', read: readPs }
  throw new Error(`${platform} is not supported (Linux and macOS only)`)
}
