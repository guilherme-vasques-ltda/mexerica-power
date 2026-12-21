// Mexerica (MEP-1207): pure security guards for scheduled gates (allowlist, shell denylist, SSRF, redaction).
// Note: the shell denylist is defense-in-depth only. The real security boundary for `exec` gates
// on a shared backend host is the operator-configured `MEXERICA_SCHEDULED_EXEC_GATE_ALLOWLIST`
// combined with `MEXERICA_SCHEDULED_EXEC_GATES=true` and explicit human `ownerConsent: true`.
import { isIP } from 'node:net'
import { resolve } from 'node:path'

import { DEFAULT_GATE_TIMEOUT_MS, MAX_GATE_TIMEOUT_MS, MIN_GATE_TIMEOUT_MS } from './types'

import type { HttpGate, ScheduledGate } from './types'

/** Defense-in-depth denylist of shell binaries (not a substitute for the operator allowlist). */
export const FORBIDDEN_SHELL_BINARIES = new Set([
  'sh',
  'sh.exe',
  'bash',
  'bash.exe',
  'zsh',
  'zsh.exe',
  'dash',
  'dash.exe',
  'fish',
  'fish.exe',
  'ksh',
  'csh',
  'tcsh',
  'cmd',
  'cmd.exe',
  'powershell',
  'powershell.exe',
  'pwsh',
  'pwsh.exe',
  'wsl',
  'wsl.exe',
  'env',
  'env.exe',
])

export function hasControlChars(value: string): boolean {
  return value.includes('\0') || value.includes('\n') || value.includes('\r')
}

export function isForbiddenShellCommand(command: string): boolean {
  const parts = command.split(/[\\/]/)
  const base = (parts[parts.length - 1] ?? '').trim().toLowerCase()

  return base.length === 0 || FORBIDDEN_SHELL_BINARIES.has(base)
}

/**
 * Checks whether `command` is explicitly approved by the server operator's allowlist.
 * An empty allowlist rejects every command (fail-closed). Entries with a path separator
 * match by normalized path; bare names match only when the command has no path separator.
 */
export function isCommandInAllowlist(command: string, allowlist: readonly string[]): boolean {
  if (allowlist.length === 0) return false
  const trimmed = command.trim()

  if (!trimmed || hasControlChars(trimmed)) return false
  const hasSep = /[\\/]/.test(trimmed)
  const normalized = hasSep ? resolve(trimmed) : trimmed

  for (const entry of allowlist) {
    const clean = entry.trim()

    if (!clean) continue
    const entryHasSep = /[\\/]/.test(clean)

    if (entryHasSep && hasSep && resolve(clean) === normalized) return true
    if (!entryHasSep && !hasSep && clean === trimmed) return true
  }

  return false
}

/** Drops header values a gate stored before headers were removed, so they are never exposed. */
export function sanitizeScheduledGateForRead(
  gate: ScheduledGate,
  options: { exposeReads?: boolean } = {},
): ScheduledGate | { kind: 'reads' } {
  // Mexerica (MEP-1574): what a reads gate watches is the owner's alone; others see only that it exists.
  if (gate.kind === 'reads') return options.exposeReads ? gate : { kind: 'reads' }
  if (gate.kind !== 'http' || !('headers' in gate)) return gate
  const { headers: _headers, ...rest } = gate as HttpGate & { headers?: unknown }

  return rest
}

export function normalizeHostname(hostname: string): string {
  let out = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')

  while (out.endsWith('.')) out = out.slice(0, -1)

  return out
}

export function isPrivateOrLocalHostname(hostname: string): boolean {
  const normalized = normalizeHostname(hostname)

  if (!normalized) return true
  if (
    normalized === 'localhost' ||
    normalized.endsWith('.localhost') ||
    normalized.endsWith('.local') ||
    normalized.endsWith('.internal')
  ) {
    return true
  }

  const version = isIP(normalized)

  if (version === 4) return isPrivateIPv4(normalized)
  if (version === 6) return isPrivateIPv6(normalized)

  return false
}

export function isPrivateOrLocalIp(ip: string): boolean {
  const normalized = ip
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
  const version = isIP(normalized)

  if (version === 4) return isPrivateIPv4(normalized)
  if (version === 6) return isPrivateIPv6(normalized)

  return true
}

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number)

  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true
  const [a = 0, b = 0] = parts

  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  )
}

function expandIPv6(ip: string): number[] | null {
  const zoneFree = ip.split('%')[0] ?? ''
  let raw = zoneFree

  if (raw.includes('.')) {
    const lastColon = raw.lastIndexOf(':')
    const v4 = raw.slice(lastColon + 1)

    if (isIP(v4) !== 4) return null
    const octets = v4.split('.').map(Number)
    const hi = ((octets[0]! << 8) | octets[1]!).toString(16)
    const lo = ((octets[2]! << 8) | octets[3]!).toString(16)

    raw = `${raw.slice(0, lastColon + 1)}${hi}:${lo}`
  }

  const halves = raw.split('::')

  if (halves.length > 2) return null
  const left = halves[0] ? halves[0].split(':') : []
  const right = halves[1] ? halves[1].split(':') : []
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0

  if (missing < 0 || (halves.length === 1 && left.length !== 8)) return null
  const groups = [...left, ...Array<string>(missing).fill('0'), ...right]

  if (groups.length !== 8) return null
  const nums = groups.map((g) => Number.parseInt(g, 16))

  return nums.some((n) => !Number.isInteger(n) || n < 0 || n > 0xffff) ? null : nums
}

function isPrivateIPv6(ip: string): boolean {
  const g = expandIPv6(ip.toLowerCase())

  if (!g) return true
  const allZeroPrefix = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0

  // :: (unspecified), ::1 (loopback), and IPv4-compatible ::/96 (e.g. ::7f00:1)
  if (allZeroPrefix && g[5] === 0) return true
  // IPv4-mapped ::ffff:0:0/96
  if (allZeroPrefix && g[5] === 0xffff) {
    const v4 = `${g[6]! >> 8}.${g[6]! & 0xff}.${g[7]! >> 8}.${g[7]! & 0xff}`

    return isPrivateIPv4(v4)
  }
  // NAT64 well-known 64:ff9b::/96 and local-use 64:ff9b:1::/48
  if (g[0] === 0x0064 && g[1] === 0xff9b && (g[2] === 0 || g[2] === 1)) return true
  // 6to4 2002::/16 (embeds IPv4) and Teredo 2001::/32
  if (g[0] === 0x2002 || (g[0] === 0x2001 && g[1] === 0x0000)) return true
  // Unique local fc00::/7, link-local fe80::/10, deprecated site-local fec0::/10, multicast ff00::/8
  if ((g[0]! & 0xfe00) === 0xfc00) return true
  if ((g[0]! & 0xffc0) === 0xfe80) return true
  if ((g[0]! & 0xffc0) === 0xfec0) return true
  if ((g[0]! & 0xff00) === 0xff00) return true

  return false
}

export function clampGateTimeoutMs(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_GATE_TIMEOUT_MS

  return Math.min(MAX_GATE_TIMEOUT_MS, Math.max(MIN_GATE_TIMEOUT_MS, Math.trunc(value)))
}
