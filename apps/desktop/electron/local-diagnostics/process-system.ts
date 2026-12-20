import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { opendir, readFile } from 'node:fs/promises'
import { uptime } from 'node:os'

import { processName } from './ports.ts'
import { powerShell, powerShellArgs, runSystemCommand, systemOptions } from './system-command.ts'

import type { SystemCommand } from './system-command.ts'

export type SystemProcess = {
  pid: number
  ppid: number
  birth: string
  bornAt: number
  cpuMs: number
  stopped?: boolean
  name: string | null
}
export type ProcessTable = Map<number, SystemProcess>
export const MAX_PROCESSES = 4_096
const MAX_ANCESTORS = 64
const PS_FORMAT = ['-o', 'pid=,ppid=,lstart=,time=,state=,comm=']

export const validPid = (pid: number) => Number.isInteger(pid) && pid > 1 && pid <= 0x7fffffff

export function parseProcStat(line: string, ticks: number, bootTime: number): SystemProcess | null {
  const start = line.indexOf('(')
  const end = line.lastIndexOf(')')
  const pid = Number(line.slice(0, start).trim())
  const rest = line
    .slice(end + 1)
    .trim()
    .split(/\s+/)
  const ppid = Number(rest[1])
  const birth = rest[19]
  const cpu = Number(rest[11]) + Number(rest[12])

  if (
    start < 0 ||
    end <= start ||
    !validPid(pid) ||
    !/^\d+$/.test(birth) ||
    !Number.isInteger(ppid) ||
    !Number.isFinite(cpu) ||
    cpu < 0 ||
    rest[0] === 'Z'
  )
    return null

  return {
    pid,
    ppid,
    birth,
    bornAt: bootTime + (Number(birth) * 1000) / ticks,
    cpuMs: (cpu * 1000) / ticks,
    stopped: /^[Tt]/.test(rest[0]),
    name: processName(line.slice(start + 1, end)),
  }
}

function parseCpuTime(time: string) {
  const [clock, days = '0'] = time.includes('-') ? time.split('-').reverse() : [time]

  return (
    1000 *
    (Number(days) * 86400 + clock.split(':').reduce((sum, field) => sum * 60 + Number(field), 0))
  )
}

export function parsePs(output: string): ProcessTable {
  const rows: ProcessTable = new Map()

  for (const line of output.split('\n')) {
    const columns = line.trim().split(/\s+/)
    const pid = Number(columns[0])
    const ppid = Number(columns[1])
    const bornAt = Date.parse(columns.slice(2, 7).join(' '))
    const state = columns[8]
    const command = columns.slice(9).join(' ')

    if (
      !validPid(pid) ||
      !Number.isInteger(ppid) ||
      !Number.isFinite(bornAt) ||
      !columns[7] ||
      !state ||
      state.startsWith('Z') ||
      !command
    )
      continue
    const cpuMs = parseCpuTime(columns[7])

    if (!Number.isFinite(cpuMs) || cpuMs < 0) continue
    rows.set(pid, {
      pid,
      ppid,
      birth: String(bornAt),
      bornAt,
      cpuMs,
      stopped: /^[Tt]/.test(state),
      name: processName(command.slice(command.lastIndexOf('/') + 1)),
    })
  }

  return rows
}

export function parseCim(output: string): ProcessTable {
  const result: unknown = output.trim() ? JSON.parse(output) : null
  const rows: ProcessTable = new Map()

  for (const entry of Array.isArray(result) ? (result as unknown[]) : [result]) {
    if (!entry || typeof entry !== 'object') continue
    const { ProcessId, ParentProcessId, Birth, UserModeTime, KernelModeTime, Name } =
      entry as Record<string, unknown>
    const bornAt = typeof Birth === 'string' ? Date.parse(Birth) : NaN
    const counter = (value: unknown) =>
      typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN
    const cpuMs = (counter(UserModeTime) + counter(KernelModeTime)) / 10_000

    if (
      typeof ProcessId !== 'number' ||
      !validPid(ProcessId) ||
      typeof ParentProcessId !== 'number' ||
      !Number.isInteger(ParentProcessId) ||
      !Number.isFinite(bornAt) ||
      !Number.isFinite(cpuMs) ||
      cpuMs < 0
    )
      continue
    rows.set(ProcessId, {
      pid: ProcessId,
      ppid: ParentProcessId,
      birth: String(Birth),
      bornAt,
      cpuMs,
      name: typeof Name === 'string' ? processName(Name) : null,
    })
  }

  return rows
}

/** A chain cannot cross a missing parent, a newer parent, or a cycle. */
export function* ancestry(pid: number, read: (pid: number) => SystemProcess | undefined) {
  const seen = new Set<number>()
  let child: SystemProcess | undefined
  let ancestor = pid

  for (let index = 0; index < MAX_ANCESTORS; index++) {
    const row = read(ancestor)

    if (!row || seen.has(ancestor) || (child && row.bornAt > child.bornAt)) return
    seen.add(ancestor)
    yield row
    child = row
    ancestor = row.ppid
  }
}

async function linuxProcesses(signal: AbortSignal, ticks: number, bootTime: number) {
  const rows: ProcessTable = new Map()
  const pids: number[] = []

  for await (const entry of await opendir('/proc')) {
    signal.throwIfAborted()
    if (pids.length >= MAX_PROCESSES) break
    if (entry.isDirectory() && /^\d+$/.test(entry.name) && validPid(Number(entry.name))) {
      pids.push(Number(entry.name))
    }
  }
  for (let i = 0; i < pids.length; i += 24) {
    signal.throwIfAborted()
    await Promise.all(
      pids.slice(i, i + 24).map(async (pid) => {
        const stat = await readFile(`/proc/${String(pid)}/stat`, {
          encoding: 'utf8',
          signal,
        }).catch(() => '')

        if (!stat) return
        const row = parseProcStat(stat, ticks, bootTime)

        if (row?.pid === pid) rows.set(pid, row)
      }),
    )
  }
  signal.throwIfAborted()

  return rows
}

export function createProcessSystem(platform = process.platform, run = runSystemCommand) {
  const bootTime = Date.now() - uptime() * 1000
  let userHz: number | undefined

  const readPosix = (pid: number): SystemProcess | undefined => {
    if (!validPid(pid)) return undefined
    try {
      const id = String(pid)

      if (platform === 'linux') {
        return (
          parseProcStat(readFileSync(`/proc/${id}/stat`, 'utf8'), userHz ?? 100, bootTime) ??
          undefined
        )
      }
      if (platform === 'darwin') {
        const output = execFileSync('/bin/ps', ['-p', id, ...PS_FORMAT], {
          ...systemOptions,
          encoding: 'utf8',
          timeout: 150,
        })

        return parsePs(output).get(pid)
      }
    } catch {
      // A process can exit at any point during inspection.
    }

    return undefined
  }

  const list = async (signal: AbortSignal) => {
    if (platform === 'linux') {
      userHz ??=
        Number((await run('/usr/bin/getconf', ['CLK_TCK'], signal).catch(() => '100')).trim()) ||
        100

      return linuxProcesses(signal, userHz, bootTime)
    }
    if (platform === 'darwin') return parsePs(await run('/bin/ps', ['-axww', ...PS_FORMAT], signal))
    if (platform === 'win32') return windowsProcesses(run, signal)

    return new Map<number, SystemProcess>()
  }

  return { platform, readPosix, list }
}

function windowsProcesses(run: SystemCommand, signal: AbortSignal) {
  return run(
    powerShell(),
    powerShellArgs(
      'Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,UserModeTime,KernelModeTime,CreationDate | Select-Object ProcessId,ParentProcessId,Name,UserModeTime,KernelModeTime,@{n="Birth";e={$_.CreationDate.ToUniversalTime().ToString("o")}} | ConvertTo-Json -Compress',
    ),
    signal,
  ).then(parseCim)
}
