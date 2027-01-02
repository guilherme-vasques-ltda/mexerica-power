import type { StorageQuota } from './contract.ts'

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const

/** Sizes the way a person reads them, in powers of 1000 like the quota: 380 MB, 1 GB. */
export function formatSize(bytes: number, language = 'en'): string {
  let value = Math.max(0, bytes)
  let unit = 0

  while (value >= 1000 && unit < UNITS.length - 1) {
    value /= 1000
    unit++
  }
  const digits = unit === 0 || value >= 10 ? 0 : 1
  const number = new Intl.NumberFormat(language, { maximumFractionDigits: digits }).format(value)

  return `${number} ${UNITS[unit]}`
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

const freeOf = (free: unknown, left: number) => (isCount(free) ? free : Math.max(0, left))

export function parseQuota(raw: unknown): StorageQuota | null {
  if (!isObject(raw) || !isCount(raw.bytes)) return null
  const limitBytes = isCount(raw.limitBytes) ? raw.limitBytes : null

  return {
    bytes: raw.bytes,
    limitBytes,
    freeBytes: limitBytes === null ? null : freeOf(raw.freeBytes, limitBytes - raw.bytes),
  }
}

export type UsageLevel = 'ok' | 'near' | 'full'

/** How full the quota is: near from 90%, full when nothing is left; a zero limit is full. */
export function usageMeter(
  quota: StorageQuota | null,
): { percent: number; level: UsageLevel } | null {
  if (!quota || quota.limitBytes === null) return null
  if (quota.limitBytes === 0) return { percent: 100, level: 'full' }
  const percent = Math.min(100, Math.round((quota.bytes / quota.limitBytes) * 100))
  const level: UsageLevel = (quota.freeBytes ?? 0) <= 0 ? 'full' : percent >= 90 ? 'near' : 'ok'

  return { percent, level }
}
