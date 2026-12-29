// Mexerica (MEP-902): safe public HTTPS validation, redaction, and SHA-256 fetching for cron prechecks.
import { createHash } from 'node:crypto'
import dns from 'node:dns/promises'

import { AppError } from '@/lib/errors'
import {
  OutboundBlockedError,
  blockedUrlReason,
  isBlockedAddress,
  pinnedRequest,
  privateHostReason,
  resolvePublicTarget,
} from '@/lib/net/safe-outbound'

import {
  hashPrecheckField,
  invalidPrecheckReading,
  precheckJsonFieldPattern,
} from './trigger-precheck-json'

export { sanitizePrecheckError } from './trigger-precheck-json'

import type { TriggerType } from '@/lib/agent/trigger-db'
import type { HostLookup } from '@/lib/net/safe-outbound'

export const PRECHECK_MAX_URL_LENGTH = 2048
export const PRECHECK_TIMEOUT_MS = 10_000
export const PRECHECK_MAX_BODY_BYTES = 1024 * 1024

export type TriggerPrecheck = {
  kind: 'http'
  url: string
  /** An own top-level JSON field whose change must persist across two scheduled reads. */
  confirmJsonField?: string
}

export type TriggerPrecheckHistory = {
  kind: 'http'
  origin: string
}

export type PrecheckFetchDeps = {
  lookup?: HostLookup
  request?: typeof pinnedRequest
  timeoutMs?: number
  maxBodyBytes?: number
}

const CONTROL_CHARS_RE = /\p{Cc}/u
const defaultLookup: HostLookup = async (hostname, options) => await dns.lookup(hostname, options)

/** Why `raw` cannot be used as a cron precheck URL, or null when it is safe and public HTTPS on port 443. */
export function precheckUrlReason(raw: string): string | null {
  const trimmed = raw.trim()

  if (!trimmed) return 'precheck.url is required'
  if (trimmed.length > PRECHECK_MAX_URL_LENGTH)
    return `precheck.url must be at most ${String(PRECHECK_MAX_URL_LENGTH)} characters`
  if (CONTROL_CHARS_RE.test(trimmed)) return 'precheck.url must not contain control characters'

  let url: URL

  try {
    url = new URL(trimmed)
  } catch {
    return 'precheck.url must be a valid URL'
  }
  if (url.href.length > PRECHECK_MAX_URL_LENGTH)
    return `precheck.url must be at most ${String(PRECHECK_MAX_URL_LENGTH)} characters`
  if (url.username || url.password) return 'precheck.url must not contain embedded credentials'
  if (url.protocol !== 'https:') return 'precheck.url must use https://'
  if (url.port !== '' && url.port !== '443')
    return 'precheck.url must use the default HTTPS port (443)'

  return privateHostReason(url) ?? blockedUrlReason(url.href)
}

/** Validates and normalizes `precheck` on trigger creation and update. */
export function parseTriggerPrecheck(triggerType: TriggerType, raw: unknown): TriggerPrecheck {
  if (triggerType !== 'cron')
    throw new AppError(400, 'invalid_request', 'precheck is only valid for cron triggers')
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new AppError(400, 'invalid_request', 'precheck must be an object with kind and url')
  const record = raw as Record<string, unknown>
  const unknownKeys = Object.keys(record).filter(
    (key) => key !== 'kind' && key !== 'url' && key !== 'confirmJsonField',
  )

  if (unknownKeys.length > 0)
    throw new AppError(400, 'invalid_request', `Unknown precheck field: ${String(unknownKeys[0])}`)
  if (record.kind !== 'http')
    throw new AppError(400, 'invalid_request', 'precheck.kind must be "http"')
  if (typeof record.url !== 'string')
    throw new AppError(400, 'invalid_request', 'precheck.url must be a string')
  const reason = precheckUrlReason(record.url)

  if (reason) throw new AppError(400, 'invalid_request', reason)

  const field = record.confirmJsonField

  if (field !== undefined && (typeof field !== 'string' || !precheckJsonFieldPattern.test(field)))
    throw new AppError(
      400,
      'invalid_request',
      'precheck.confirmJsonField must be a JSON key of 1–64 letters, digits, underscores or hyphens',
    )

  return {
    kind: 'http',
    url: new URL(record.url.trim()).href,
    ...(field === undefined ? {} : { confirmJsonField: field }),
  }
}

/** Redacts a precheck down to `{ kind, origin }` for trigger audit history (no path, query, or fragment). */
export function redactPrecheckForHistory(precheck: TriggerPrecheck): TriggerPrecheckHistory {
  try {
    const parsed = new URL(precheck.url)

    return { kind: precheck.kind, origin: parsed.origin }
  } catch {
    return { kind: precheck.kind, origin: '[redacted-origin]' }
  }
}

type ChunkReader = {
  read: () => Promise<{ done: boolean; value?: Uint8Array }>
  cancel: () => Promise<unknown>
}

async function withAbortSignal<T>(
  promise: Promise<T>,
  signal: AbortSignal,
  onAbortCleanup?: () => void,
): Promise<T> {
  if (signal.aborted) throw new Error('Precheck timed out')

  return await new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      onAbortCleanup?.()
      reject(new Error('Precheck timed out'))
    }

    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (result) => {
        signal.removeEventListener('abort', onAbort)
        resolve(result)
      },
      (err: unknown) => {
        signal.removeEventListener('abort', onAbort)
        reject(err instanceof Error ? err : new Error(String(err)))
      },
    )
  })
}

async function hashResponseBody(
  response: Response,
  maxBodyBytes: number,
  controller: AbortController,
  field?: string,
): Promise<string> {
  const contentLength = response.headers.get('content-length')
  const declared = contentLength === null ? undefined : Number(contentLength)

  if (declared !== undefined && Number.isFinite(declared) && declared > maxBodyBytes) {
    await response.body?.cancel().catch(() => null)
    throw new Error('Precheck response exceeds 1 MiB limit')
  }

  const hasher = createHash('sha256')

  const chunks: Uint8Array[] | null = field === undefined ? null : []

  if (!response.body)
    return field === undefined ? hasher.digest('hex') : hashPrecheckField([], field)

  const reader = response.body.getReader()
  let totalBytes = 0

  try {
    for (;;) {
      const { done, value } = await withAbortSignal(
        (reader as ChunkReader).read(),
        controller.signal,
        () => {
          void reader.cancel().catch(() => null)
        },
      )

      if (done || !value) break
      totalBytes += value.byteLength
      if (totalBytes > maxBodyBytes) {
        controller.abort()
        await reader.cancel().catch(() => null)
        throw new Error('Precheck response exceeds 1 MiB limit')
      }
      if (chunks) chunks.push(value)
      else hasher.update(value)
    }
  } finally {
    reader.releaseLock()
  }

  if (field === undefined || !chunks) return hasher.digest('hex')
  if (declared !== undefined && declared !== totalBytes) throw new Error(invalidPrecheckReading)

  return hashPrecheckField(chunks, field)
}

/** Resolves `url` once and refuses it when any resolved address is private or reserved. */
export async function resolveCheckedTarget(url: URL, lookup: HostLookup, signal: AbortSignal) {
  let resolvedAddresses: string[] = []
  const target = await withAbortSignal(
    resolvePublicTarget(url.href, async (hostname, options) => {
      const entries = await lookup(hostname, options)

      resolvedAddresses = entries.map((entry) => entry.address)

      return entries
    }),
    signal,
  )

  if (
    isBlockedAddress(target.address) ||
    resolvedAddresses.some((addr) => isBlockedAddress(addr))
  ) {
    throw new OutboundBlockedError(
      `Host ${target.hostname} resolves to a private / loopback / reserved IP`,
      400,
    )
  }

  return target
}

async function assertOkResponse(response: Response): Promise<void> {
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => null)
    throw new Error(`Precheck rejected HTTP redirect (${String(response.status)})`)
  }
  if (response.status < 200 || response.status >= 300) {
    await response.body?.cancel().catch(() => null)
    throw new Error(`Precheck returned HTTP ${String(response.status)}`)
  }
}

/**
 * Fetches `rawUrl` over a fresh DNS-pinned public HTTPS connection (port 443,
 * no redirects), sharing a single strict timeout across DNS + HTTP + body read
 * and a 1 MiB body ceiling, returning the lowercase hex SHA-256 digest.
 */
export async function fetchPrecheckHash(
  rawUrl: string,
  deps?: PrecheckFetchDeps,
  field?: string,
): Promise<string> {
  const reason = precheckUrlReason(rawUrl)

  if (reason) throw new OutboundBlockedError(reason, 400)
  const url = new URL(rawUrl.trim())
  const timeoutMs = deps?.timeoutMs ?? PRECHECK_TIMEOUT_MS
  const maxBodyBytes = deps?.maxBodyBytes ?? PRECHECK_MAX_BODY_BYTES
  const controller = new AbortController()
  const timedOut = { value: false }
  const timer = setTimeout(() => {
    timedOut.value = true
    controller.abort()
  }, timeoutMs)

  try {
    const target = await resolveCheckedTarget(url, deps?.lookup ?? defaultLookup, controller.signal)

    if (controller.signal.aborted) throw new Error('Precheck timed out')
    const response = await (deps?.request ?? pinnedRequest)({
      url,
      method: 'GET',
      headers: new Headers({
        'accept-encoding': 'identity',
        'user-agent': 'Mexerica-Trigger-Precheck/1.0',
      }),
      signal: controller.signal,
      target,
    })

    await assertOkResponse(response)
    if (field !== undefined && (response.status === 206 || response.headers.has('content-range'))) {
      await response.body?.cancel().catch(() => null)
      throw new Error(invalidPrecheckReading)
    }

    return await hashResponseBody(response, maxBodyBytes, controller, field)
  } catch (error) {
    if (timedOut.value) throw new Error('Precheck timed out', { cause: error })
    throw error
  } finally {
    clearTimeout(timer)
  }
}
