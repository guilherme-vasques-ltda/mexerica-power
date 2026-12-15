import { isIP } from 'node:net'

import type { LocalListener } from '../../src/api/local-diagnostics-types.ts'

export type Listener = Pick<LocalListener, 'address' | 'port' | 'family' | 'pid' | 'name'> & {
  inode?: string
}

export const validPort = (port: number) => Number.isInteger(port) && port >= 1 && port <= 65535

export const processName = (name: string) =>
  name
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .trim()
    .slice(0, 120) || null

export function parseEndpoint(endpoint: string, hint: Listener['family'] = 'unknown') {
  const split = /^(.*):(\d{1,5})$/.exec(endpoint)

  if (!split) return null
  const address = split[1].replace(/^\[(.*)\]$/, '$1')
  const port = Number(split[2])
  const ip = isIP(address)

  if (!validPort(port) || (!ip && address !== '*')) return null

  return {
    address,
    port,
    family: ip === 4 ? ('ipv4' as const) : ip === 6 ? ('ipv6' as const) : hint,
  }
}

function listener(endpoint: string, pid?: unknown, name?: unknown, family?: Listener['family']) {
  const parsed = parseEndpoint(endpoint, family)
  const number = typeof pid === 'string' && /^\d+$/.test(pid) ? Number(pid) : pid

  return (
    parsed && {
      ...parsed,
      pid: typeof number === 'number' && Number.isSafeInteger(number) && number > 0 ? number : null,
      name: typeof name === 'string' ? processName(name) : null,
    }
  )
}

export function parseLsofListeners(output: string): Listener[] {
  let pid = ''
  let name = ''
  let family: Listener['family'] = 'unknown'
  const rows: Listener[] = []

  for (const line of output.split('\n')) {
    const value = line.slice(1).trim()

    switch (line[0]) {
      case 'p':
        pid = value
        name = ''
        family = 'unknown'
        break
      case 'c':
        name = value
        break
      case 'f':
        family = 'unknown'
        break
      case 't':
        family = value === 'IPv4' ? 'ipv4' : value === 'IPv6' ? 'ipv6' : 'unknown'
        break
      case 'n': {
        const row = listener(value, pid, name, family)

        if (row) rows.push(row)
        break
      }
    }
  }

  return rows
}

export function parseSsListeners(output: string): Listener[] {
  return output.split('\n').flatMap((line) => {
    const [state, , , local] = line.trim().split(/\s+/)

    if (state !== 'LISTEN' || !local) return []
    const owners = [...line.matchAll(/"((?:[^"\\]|\\.)*)",pid=(\d+)/g)]

    return (
      owners.length ? owners.map((owner) => listener(local, owner[2], owner[1])) : [listener(local)]
    ).filter((row) => row !== null)
  })
}

function procAddress(hex: string, family: 'ipv4' | 'ipv6') {
  if (!(family === 'ipv4' ? /^[\da-f]{8}$/i : /^[\da-f]{32}$/i).test(hex)) return null
  const bytes = Buffer.from(hex, 'hex')

  // procfs prints each native-endian 32-bit word in hex.
  if (new Uint8Array(Uint16Array.of(1).buffer)[0] === 1) bytes.swap32()
  if (family === 'ipv4') return [...bytes].join('.')

  return (bytes.toString('hex').match(/.{4}/g) ?? [])
    .map((part) => parseInt(part, 16).toString(16))
    .join(':')
}

export function parseProcTcpListeners(output: string, family: 'ipv4' | 'ipv6'): Listener[] {
  return output.split('\n').flatMap((line) => {
    const columns = line.trim().split(/\s+/)
    const [hex, port] = (columns[1] ?? '').split(':')

    if (columns[3] !== '0A' || !/^[\da-f]{4}$/i.test(port ?? '')) return []
    const address = procAddress(hex, family)
    const row = address && listener(`${address}:${String(parseInt(port, 16))}`)

    return row ? [{ ...row, inode: /^\d+$/.test(columns[9]) ? columns[9] : undefined }] : []
  })
}

export function parseWindowsTcpJson(output: string): Listener[] {
  const data: unknown = output.trim() ? JSON.parse(output) : null

  return (Array.isArray(data) ? (data as unknown[]) : [data]).flatMap((entry) => {
    if (
      !entry ||
      typeof entry !== 'object' ||
      !('LocalAddress' in entry) ||
      !('LocalPort' in entry)
    )
      return []
    if (typeof entry.LocalAddress !== 'string' || typeof entry.LocalPort !== 'number') return []
    if ('State' in entry && entry.State !== 'Listen' && entry.State !== 2) return []
    const row = listener(
      `${entry.LocalAddress}:${String(entry.LocalPort)}`,
      'OwningProcess' in entry ? entry.OwningProcess : undefined,
    )

    return row ? [row] : []
  })
}

export function parseNetstatListeners(output: string): Listener[] {
  return output.split('\n').flatMap((line) => {
    const [protocol, local, remote, state, pid] = line.trim().split(/\s+/)

    if (protocol !== 'TCP' || !local || state === 'BOUND') return []
    // The state label is localized. A TCP listener has a zero remote endpoint.
    if (state !== 'LISTENING' && remote !== '0.0.0.0:0' && remote !== '[::]:0') return []
    const row = listener(local, pid)

    return row ? [row] : []
  })
}

function canonicalAddress(address: string) {
  if (isIP(address) !== 6) return address
  const [ip, scope] = address.split('%')
  const host = new URL(`http://[${ip}]`).hostname

  return scope ? `${host}%${scope}` : host
}

export function endpointKey(row: Pick<Listener, 'address' | 'port' | 'family'>) {
  return JSON.stringify([canonicalAddress(row.address), row.family, row.port])
}

export function normalizeListeners(records: Listener[]): Listener[] {
  const unique = new Map<string, Listener>()

  for (const row of records) {
    const key = JSON.stringify([endpointKey(row), row.pid, row.inode])

    if (!unique.has(key) || row.name) unique.set(key, row)
  }

  return [...unique.values()].sort((a, b) => a.port - b.port || a.address.localeCompare(b.address))
}

export function matchesConflict(row: Listener, port?: number, address?: string) {
  if (port === undefined || row.port !== port) return false
  if (!address || address === '*' || row.address === '*') return true
  const family = isIP(address)

  return (
    (family === 4 && row.address === '0.0.0.0') ||
    (family === 6 && canonicalAddress(row.address) === '[::]') ||
    canonicalAddress(row.address) === canonicalAddress(address)
  )
}
