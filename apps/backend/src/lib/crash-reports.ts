// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Electron's Crashpad upload yields one expiring metadata record, never a dump.
import { createHash, randomUUID } from 'node:crypto'

import { config } from '@/config'
import { db } from '@/lib/db'
import { consumePairQuota } from '@/lib/download-handoff-rate-limit'
import { AppError } from '@/lib/errors'

import type { DownloadHandoffRateLimitResult } from '@/lib/download-handoff-rate-limit'
import type { Db } from 'mongodb'

export const CRASH_REPORT_MAX_BYTES = 10 * 1024 * 1024
const DAY = 24 * 60 * 60
const HOUR = 60 * 60
// Crashpad on the client already uploads at most one report per hour.
const DEVICE_PER_DAY = 10
const DEVICE_PER_HOUR = 3
const IP_PER_DAY = 50
const GLOBAL_PER_DAY = 1000
const RETENTION_SECONDS = 7 * DAY

export type CrashReportMetadata = {
  electronVersion?: string
  appVersion?: string
  platform?: string
  arch?: string
  processType?: string
}

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-(?:alpha|beta|rc|dev|nightly)[.-]\d{1,8})?$/
const FIELDS = {
  ver: ['electronVersion', VERSION],
  _version: ['appVersion', VERSION],
  platform: ['platform', /^(?:darwin|linux|win32)$/],
  arch: ['arch', /^(?:arm64|x64|arm|ia32)$/],
  process_type: ['processType', /^(?:browser|renderer|gpu-process|utility|zygote)$/],
} as const

/** Keeps only the allowlisted Crashpad annotations, in a fixed shape. */
export function crashReportMetadata(fields: Record<string, unknown>): CrashReportMetadata {
  const metadata: CrashReportMetadata = {}

  for (const [field, [key, pattern]] of Object.entries(FIELDS)) {
    const value = fields[field]

    if (typeof value === 'string' && value === value.trim() && pattern.test(value)) {
      metadata[key] = value
    }
  }

  return metadata
}

const hash = (value: string) => createHash('sha256').update(value).digest('hex')

/** The quota key for an address: IPv4 as is (also when IPv4-mapped), IPv6 by its /64 network. */
export function ipQuotaKey(ip: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1]

  if (mapped) return mapped
  if (!ip.includes(':')) return ip
  const [head = '', tail = ''] = ip.toLowerCase().split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const groups = ip.includes('::')
    ? [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
    : left

  return groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ''))
    .join(':')
}

// Checked before the body is read: per address, and a global daily cap.
export function consumeCrashReportIpQuota(ip: string): Promise<DownloadHandoffRateLimitResult> {
  return consumePairQuota(
    { key: `crash-report:ip:${hash(ipQuotaKey(ip))}`, limit: IP_PER_DAY, windowSeconds: DAY },
    { key: 'crash-report:global', limit: GLOBAL_PER_DAY, windowSeconds: DAY },
  )
}

export function consumeCrashReportDeviceQuota(
  device: string,
): Promise<DownloadHandoffRateLimitResult> {
  const key = `crash-report:device:${hash(device)}`

  return consumePairQuota(
    { key: `${key}:day`, limit: DEVICE_PER_DAY, windowSeconds: DAY },
    { key: `${key}:hour`, limit: DEVICE_PER_HOUR, windowSeconds: HOUR },
  )
}

/** A minidump starts with the 'MDMP' signature. */
export function isMinidump(bytes: Uint8Array): boolean {
  return bytes[0] === 0x4d && bytes[1] === 0x44 && bytes[2] === 0x4d && bytes[3] === 0x50
}

type CrashReportRecord = CrashReportMetadata & { _id: string; receivedAt: Date; sizeBytes: number }

const crashReports = (database: Db) =>
  database.collection<CrashReportRecord>('desktop_crash_report_metadata')
const retentionIndexes = new WeakMap<Db, Promise<string>>()

function ensureRetentionIndex(database: Db): Promise<string> {
  const existing = retentionIndexes.get(database)

  if (existing) return existing
  const created = crashReports(database)
    .createIndex(
      { receivedAt: 1 },
      { expireAfterSeconds: RETENTION_SECONDS, name: 'desktop_crash_report_metadata_ttl' },
    )
    .catch((error: unknown) => {
      retentionIndexes.delete(database)
      throw error
    })

  retentionIndexes.set(database, created)

  return created
}

export async function saveCrashReport(
  sizeBytes: number,
  metadata: CrashReportMetadata,
): Promise<{ id: string }> {
  const { bucket, accessKeyId, secretAccessKey } = config.fileTransfer.s3

  if (!bucket || !accessKeyId || !secretAccessKey) {
    throw new AppError(503, 'crash_reports_unconfigured', 'Crash report storage is not configured')
  }
  const database = db()

  await ensureRetentionIndex(database)
  const id = randomUUID()

  await crashReports(database).insertOne({
    ...metadata,
    _id: id,
    receivedAt: new Date(),
    sizeBytes,
  })

  return { id }
}
