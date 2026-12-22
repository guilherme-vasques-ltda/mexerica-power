// Mexerica (MEP-1207): structured read-only HTTP gate runner.
// HTTPS only, no embedded credentials or custom headers, one DNS resolution checked against
// private and reserved ranges with the connection pinned to that address, no redirects,
// a hard timeout covering DNS and the request, and a 16 KB response body cap.
import dns from 'node:dns/promises'

import { OutboundBlockedError, pinnedRequest, privateHostReason } from '@/lib/net/safe-outbound'
import { resolveCheckedTarget } from '@/mexerica/trigger-precheck-http'

import { releaseGateSlot, tryAcquireGateSlot } from './concurrency'
import { isPrivateOrLocalHostname } from './guards'
import { MAX_GATE_OUTPUT_BYTES } from './types'
import { clampGateTimeoutMs } from './validate'

import type { GateEvaluationResult, HttpGate } from './types'
import type { HostLookup } from '@/lib/net/safe-outbound'

export type RunHttpGateOptions = {
  maxConcurrent: number
  lookup?: HostLookup
  request?: typeof pinnedRequest
  excerptChars?: number
}

const defaultLookup: HostLookup = async (hostname, options) => await dns.lookup(hostname, options)

export async function runHttpGate(
  gate: HttpGate,
  options: RunHttpGateOptions,
): Promise<GateEvaluationResult> {
  const startedAt = Date.now()
  let parsed: URL

  try {
    parsed = new URL(gate.url)
  } catch {
    return errorSkip('invalid_url', startedAt)
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return errorSkip('invalid_url', startedAt)
  }
  if (isPrivateOrLocalHostname(parsed.hostname) || privateHostReason(parsed)) {
    return errorSkip('blocked_private_host', startedAt)
  }
  if (!tryAcquireGateSlot(options.maxConcurrent)) {
    return errorSkip('concurrency_limit', startedAt)
  }

  const timeoutMs = clampGateTimeoutMs(gate.timeoutMs)
  const controller = new AbortController()
  const timer = setTimeout(() => {
    controller.abort()
  }, timeoutMs)
  const method = gate.method ?? 'GET'
  const expectStatus = gate.expectStatus ?? 200

  try {
    const target = await resolveCheckedTarget(
      parsed,
      options.lookup ?? defaultLookup,
      controller.signal,
    )
    const response = await (options.request ?? pinnedRequest)({
      url: parsed,
      method,
      headers: new Headers({
        'accept-encoding': 'identity',
        'user-agent': 'Mexerica-Scheduled-Gate/1.0',
      }),
      signal: controller.signal,
      target,
    })
    const statusCode = response.status

    if (statusCode !== expectStatus) {
      void response.body?.cancel()

      return {
        decision: 'skip',
        kind: 'http',
        reason: 'status_mismatch',
        durationMs: Date.now() - startedAt,
        statusCode,
      }
    }

    const keep = isTextAnswer(response) ? (options.excerptChars ?? 0) : 0

    if (method === 'HEAD' || (!gate.expectBodyContains && keep === 0)) {
      void response.body?.cancel()

      return {
        decision: 'pass',
        kind: 'http',
        reason: 'http_match',
        durationMs: Date.now() - startedAt,
        statusCode,
      }
    }

    const { text, bytes, truncated } = await readBodyCapped(response)
    const matched = text.includes(gate.expectBodyContains ?? '')

    return {
      decision: matched ? 'pass' : 'skip',
      kind: 'http',
      reason: matched ? 'http_match' : 'body_mismatch',
      durationMs: Date.now() - startedAt,
      statusCode,
      outputBytes: bytes,
      truncated,
      ...(keep > 0 && text ? { excerpt: text.slice(0, keep).replace(/[\uD800-\uDBFF]$/, '') } : {}),
    }
  } catch (error) {
    if (controller.signal.aborted) return errorSkip('timeout', startedAt)
    if (error instanceof OutboundBlockedError && error.status === 400) {
      return errorSkip('blocked_private_host', startedAt)
    }

    return errorSkip('http_error', startedAt)
  } finally {
    clearTimeout(timer)
    releaseGateSlot()
  }
}

/** Plain text and JSON read well as they are; a web page's markup does not. */
function isTextAnswer(response: Response): boolean {
  const type = (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()

  return type === 'text/plain' || type === 'text/csv' || /^application\/(.+\+)?json$/.test(type)
}

async function readBodyCapped(
  response: Response,
): Promise<{ text: string; bytes: number; truncated: boolean }> {
  if (!response.body) return { text: '', bytes: 0, truncated: false }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0
  let truncated = false

  try {
    for (;;) {
      const { done, value } = (await reader.read()) as {
        done: boolean
        value: Uint8Array | undefined
      }

      if (done) break
      if (!value || value.byteLength === 0) continue
      const remaining = MAX_GATE_OUTPUT_BYTES - bytes

      if (value.byteLength > remaining) {
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining))
          bytes += remaining
        }
        truncated = true
        await reader.cancel()
        break
      }
      chunks.push(value)
      bytes += value.byteLength
    }
  } finally {
    reader.releaseLock()
  }

  return { text: Buffer.concat(chunks).toString('utf8'), bytes, truncated }
}

function errorSkip(reason: string, startedAt: number): GateEvaluationResult {
  return {
    decision: 'skip',
    kind: 'http',
    reason,
    errored: true,
    durationMs: Date.now() - startedAt,
  }
}
