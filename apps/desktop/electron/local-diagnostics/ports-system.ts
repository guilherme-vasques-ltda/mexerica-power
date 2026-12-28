import { open, opendir, readlink } from 'node:fs/promises'

import {
  normalizeListeners,
  parseLsofListeners,
  parseNetstatListeners,
  parseProcTcpListeners,
  parseSsListeners,
  parseWindowsTcpJson,
} from './ports.ts'
import { powerShell, powerShellArgs, runSystemCommand, windowsSystem } from './system-command.ts'

import type { LocalPortsSnapshot } from '../../shared/types/local-diagnostics-types.ts'
import type { Listener } from './ports.ts'
import type { ProcessTable } from './process-system.ts'
import type { SystemCommand } from './system-command.ts'

export type CollectedPorts = { status: LocalPortsSnapshot['status']; rows: Listener[] }
const unavailable = (): CollectedPorts => ({ status: 'unavailable', rows: [] })
const PROC_LIMIT = 2 * 1024 * 1024
const MAX_FDS = 8_192

async function readProcTcp(file: string, signal: AbortSignal) {
  const handle = await open(file, 'r')

  try {
    const buffer = Buffer.allocUnsafe(PROC_LIMIT)
    let offset = 0

    while (offset < buffer.length) {
      signal.throwIfAborted()
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset)

      if (!bytesRead) return buffer.toString('utf8', 0, offset)
      offset += bytesRead
    }

    return buffer.toString('utf8', 0, buffer.lastIndexOf(0x0a) + 1)
  } finally {
    await handle.close()
  }
}

async function indexSockets(tracked: ProcessTable, inodes: Set<string>, signal: AbortSignal) {
  const owners = new Map<string, Set<number>>()
  let remaining = MAX_FDS

  for (const pid of tracked.keys()) {
    signal.throwIfAborted()
    const path = `/proc/${String(pid)}/fd`
    const dir = await opendir(path).catch(() => {})

    if (!dir) continue
    for await (const fd of dir) {
      signal.throwIfAborted()
      if (remaining-- <= 0) return owners
      if (!/^\d+$/.test(fd.name)) continue
      const link = await readlink(`${path}/${fd.name}`).catch(() => '')
      const inode = /^socket:\[(\d+)\]$/.exec(link)?.[1]

      if (!inode || !inodes.has(inode)) continue
      const pids = owners.get(inode) ?? new Set<number>()

      pids.add(pid)
      owners.set(inode, pids)
    }
  }

  return owners
}

export async function collectProcPorts(
  tracked: ProcessTable,
  signal: AbortSignal,
): Promise<CollectedPorts> {
  const [v4, v6] = await Promise.all([
    readProcTcp('/proc/net/tcp', signal).catch(() => null),
    readProcTcp('/proc/net/tcp6', signal).catch(() => null),
  ])

  if (v4 === null && v6 === null) return unavailable()
  const records = [
    ...parseProcTcpListeners(v4 ?? '', 'ipv4'),
    ...parseProcTcpListeners(v6 ?? '', 'ipv6'),
  ]
  const inodes = new Set(records.flatMap(({ inode }) => (inode ? [inode] : [])))
  const owners = inodes.size
    ? await indexSockets(tracked, inodes, signal)
    : new Map<string, Set<number>>()
  const rows = records.flatMap((row) => {
    const pids = row.inode && owners.get(row.inode)

    return pids
      ? [...pids].map((pid) => ({ ...row, pid, name: tracked.get(pid)?.name ?? null }))
      : [row]
  })

  return { status: 'partial', rows: normalizeListeners(rows) }
}

export function createPortCollector(
  platform = process.platform,
  run: SystemCommand = runSystemCommand,
  proc = collectProcPorts,
) {
  return async (tracked: ProcessTable, signal: AbortSignal): Promise<CollectedPorts> => {
    try {
      // Only these systems have collectors.
      switch (platform as string) {
        case 'darwin': {
          const output = await run(
            '/usr/sbin/lsof',
            ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpcftn'],
            signal,
          )
          const rows = parseLsofListeners(output)

          return { status: 'partial', rows: normalizeListeners(rows) }
        }
        case 'linux': {
          const output = await run('/usr/bin/ss', ['-H', '-ltnp'], signal)

          return fromOutput(output, parseSsListeners)
        }
        case 'win32': {
          const output = await run(
            powerShell(),
            powerShellArgs(
              'Get-NetTCPConnection -State Listen | Select-Object LocalAddress,LocalPort,OwningProcess | ConvertTo-Json -Compress',
            ),
            signal,
          )

          return fromOutput(output, parseWindowsTcpJson)
        }
        default:
          return unavailable()
      }
    } catch (error) {
      if (signal.aborted) return unavailable()
      if (platform === 'darwin' && lsofFoundNoListeners(error)) return { status: 'ok', rows: [] }
      try {
        if (platform === 'linux') return await proc(tracked, signal)
        if (platform === 'win32') {
          const output = await run(windowsSystem('netstat.exe'), ['-ano'], signal)

          return fromOutput(output, parseNetstatListeners)
        }
      } catch {
        // Both sources are inaccessible or exceeded their limits.
      }

      return unavailable()
    }
  }
}

function lsofFoundNoListeners(error: unknown) {
  return (
    error instanceof Error &&
    'code' in error &&
    error.code === 1 &&
    'stderr' in error &&
    error.stderr === '' &&
    (!('stdout' in error) || error.stdout === '')
  )
}

function fromOutput(output: string, parse: (output: string) => Listener[]): CollectedPorts {
  const rows = normalizeListeners(parse(output))

  return { status: rows.some((row) => row.pid === null) ? 'partial' : 'ok', rows }
}
