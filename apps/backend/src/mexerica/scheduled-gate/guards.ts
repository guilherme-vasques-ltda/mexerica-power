// Mexerica (MEP-1207): pure security guards for scheduled gates (shell binaries & SSRF hosts).
import { isIP } from 'node:net'

import { DEFAULT_GATE_TIMEOUT_MS, MAX_GATE_TIMEOUT_MS, MIN_GATE_TIMEOUT_MS } from './types'

/** Binaries that execute arbitrary shell commands or wrap another command line. */
export const FORBIDDEN_SHELL_BINARIES = new Set([
  'sh',
  'bash',
  'zsh',
  'dash',
  'fish',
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
])

export function hasControlChars(value: string): boolean {
  return value.includes('\0') || value.includes('\n') || value.includes('\r')
}

export function isForbiddenShellCommand(command: string): boolean {
  const parts = command.split(/[\\/]/)
  const base = (parts[parts.length - 1] ?? '').trim().toLowerCase()

  return base.length === 0 || FORBIDDEN_SHELL_BINARIES.has(base)
}

export function isPrivateOrLocalHostname(hostname: string): boolean {
  const normalized = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')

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

function isPrivateIPv6(ip: string): boolean {
  const lower = ip.toLowerCase()

  if (lower === '::' || lower === '::1') return true
  if (lower.startsWith('::ffff:')) {
    const mapped = lower.slice('::ffff:'.length)

    return isIP(mapped) === 4 ? isPrivateIPv4(mapped) : true
  }

  return lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')
}

export function clampGateTimeoutMs(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_GATE_TIMEOUT_MS

  return Math.min(MAX_GATE_TIMEOUT_MS, Math.max(MIN_GATE_TIMEOUT_MS, Math.trunc(value)))
}
