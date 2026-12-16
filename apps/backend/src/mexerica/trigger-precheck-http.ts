// Mexerica (MEP-902): safe public HTTPS validation and SHA-256 fetching for cron trigger prechecks.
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

import type { TriggerType } from '@/lib/agent/trigger-db'
import type { HostLookup } from '@/lib/net/safe-outbound'

export const PRECHECK_MAX_URL_LENGTH = 2048
export const PRECHECK_TIMEOUT_MS = 10_000
export const PRECHECK_MAX_BODY_BYTES = 1024 * 1024

export type TriggerPrecheck = {
  kind: 'http'
  url: string
}

export type PrecheckFetchDeps = {
  lookup?: HostLookup
  request?: typeof pinnedRequest
  timeoutMs?: number
  maxBodyBytes?: number
}

const CONTROL_CHARS_RE = /\p{Cc}/u
const MAX_ERROR_LENGTH = 240
const defaultLookup: HostLookup = async (hostname, options) => await dns.lookup(hostname, options)

/** Why `raw` cannot be used as a cron precheck URL, or null when it is safe and public HTTPS. */
export function precheckUrlReason(raw: string): string | null {
  const trimmed = raw.trim()

  if (!trimmed) return 'precheck.url is required'
  if (trimmed.length > PRECHECK_MAX_URL_LENGTH) {
    return `precheck.url must be at most ${String(PRECHECK_MAX_URL_LENGTH)} characters`
  }
  if (CONTROL_CHARS_RE.test(trimmed)) return 'precheck.url must not contain control characters'

  let url: URL

  try {
    url = new URL(trimmed)
  } catch {
    return 'precheck.url must be a valid URL'
  }

  if (url.href.length > PRECHECK_MAX_URL_LENGTH) {
    return `precheck.url must be at most ${String(PRECHECK_MAX_URL_LENGTH)} characters`
  }
  if (url.username || url.password) return 'precheck.url must not contain embedded credentials'
  if (url.protocol !== 'https:') return 'precheck.url must use https://'

  const privateReason = privateHostReason(url)

  if (privateReason) return privateReason
  const blocked = blockedUrlReason(url.href)

  if (blocked) return blocked

  return null
}

/** Validates and normalizes `precheck` on trigger creation and update. */
export function parseTriggerPrecheck(triggerType: TriggerType, raw: unknown): TriggerPrecheck {
  if (triggerType !== 'cron') {
    throw new AppError(400, 'invalid_request', 'precheck is only valid for cron triggers')
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new AppError(400, 'invalid_request', 'precheck must be an object with kind and url')
  }
  const record = raw as Record<string, unknown>
  const unknownKeys = Object.keys(record).filter((key) => key !== 'kind' && key !== 'url')

  if (unknownKeys.length > 0) {
    throw new AppError(400, 'invalid_request', `Unknown precheck field: ${String(unknownKeys[0])}`)
  }
  if (record.kind !== 'http') {
    throw new AppError(400, 'invalid_request', 'precheck.kind must be "http"')
  }
  if (typeof record.url !== 'string') {
    throw new AppError(400, 'invalid_request', 'precheck.url must be a string')
  }
  const reason = precheckUrlReason(record.url)

  if (reason) throw new AppError(400, 'invalid_request', reason)

  return { kind: 'http', url: new URL(record.url.trim()).href }
}

/** Redacts URLs, tokens and control characters before storing `precheckState.lastError`. */
export function sanitizePrecheckError(error: unknown): string {
  let raw = ''

  if (error instanceof Error) raw = error.message
  else if (typeof error === 'string') raw = error

  const redacted = raw
    .replace(/\b(?:https?|ftp):\/\/\S+/giu, '[redacted-url]')
    .replace(/\b(?:bearer|basic)\s+[a-z0-9._~+/-]+=*/giu, '[redacted-credential]')
    .replace(
      /\b(token|api[_-]?key|secret|password|passwd|auth|authorization|key)\s*[:=]\s*\S+/giu,
      '$1=[redacted]',
    )
    .replace(/[\r\n\t]+/gu, ' ')
    .replace(/\p{Cc}+/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, MAX_ERROR_LENGTH)
    .trimEnd()

  return redacted || 'Precheck request failed'
}

type ChunkReader = {
  read: () => Promise<{ done: boolean; value?: Uint8Array }>
  cancel: () => Promise<unknown>
}

async function readChunkWithSignal(
  reader: ChunkReader,
  signal: AbortSignal,
): Promise<{ done: boolean; value?: Uint8Array }> {
  if (signal.aborted) throw new Error('Precheck timed out')

  return await new Promise<{ done: boolean; value?: Uint8Array }>((resolve, reject) => {
    const onAbort = () => {
      void reader.cancel().catch(() => null)
      reject(new Error('Precheck timed out'))
    }

    signal.addEventListener('abort', onAbort, { once: true })
    reader.read().then(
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
): Promise<string> {
  const contentLength = response.headers.get('content-length')

  if (contentLength !== null) {
    const declared = Number(contentLength)

    if (Number.isFinite(declared) && declared > maxBodyBytes) {
      await response.body?.cancel().catch(() => null)
      throw new Error('Precheck response exceeds 1 MiB limit')
    }
  }

  const hasher = createHash('sha256')

  if (!response.body) return hasher.digest('hex')

  const reader = response.body.getReader()
  let totalBytes = 0

  try {
    for (;;) {
      const { done, value } = await readChunkWithSignal(reader, controller.signal)

      if (done || !value) break
      totalBytes += value.byteLength
      if (totalBytes > maxBodyBytes) {
        controller.abort()
        await reader.cancel().catch(() => null)
        throw new Error('Precheck response exceeds 1 MiB limit')
      }
      hasher.update(value)
    }
  } finally {
    reader.releaseLock()
  }

  return hasher.digest('hex')
}

async function resolveCheckedTarget(url: URL, lookup: HostLookup) {
  let resolvedAddresses: string[] = []
  const target = await resolvePublicTarget(url.href, async (hostname, options) => {
    const entries = await lookup(hostname, options)

    resolvedAddresses = entries.map((entry) => entry.address)

    return entries
  })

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
 * Fetches `rawUrl` over a DNS-pinned public HTTPS connection without following
 * redirects, enforcing strict timeout and body-size ceilings, and returns the
 * lowercase hex SHA-256 digest of the response body.
 */
export async function fetchPrecheckHash(rawUrl: string, deps?: PrecheckFetchDeps): Promise<string> {
  const reason = precheckUrlReason(rawUrl)

  if (reason) throw new OutboundBlockedError(reason, 400)
  const url = new URL(rawUrl.trim())
  const target = await resolveCheckedTarget(url, deps?.lookup ?? defaultLookup)
  const timeoutMs = deps?.timeoutMs ?? PRECHECK_TIMEOUT_MS
  const maxBodyBytes = deps?.maxBodyBytes ?? PRECHECK_MAX_BODY_BYTES
  const controller = new AbortController()
  const timedOut = { value: false }
  const timer = setTimeout(() => {
    timedOut.value = true
    controller.abort()
  }, timeoutMs)

  try {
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

    return await hashResponseBody(response, maxBodyBytes, controller)
  } catch (error) {
    if (timedOut.value) throw new Error('Precheck timed out', { cause: error })
    throw error
  } finally {
    clearTimeout(timer)
  }
}
