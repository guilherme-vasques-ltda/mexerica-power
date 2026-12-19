// Mexerica (MEP-1207): structured read-only HTTP gate runner.
// Enforces HTTPS, no embedded credentials, no private/loopback/link-local hosts (SSRF guard),
// manual redirects (no SSRF bypass via 3xx), hard timeout, and a 16 KB response body cap.
import { releaseGateSlot, tryAcquireGateSlot } from './concurrency'
import { MAX_GATE_OUTPUT_BYTES } from './types'
import { clampGateTimeoutMs, isPrivateOrLocalHostname } from './validate'

import type { GateEvaluationResult, HttpGate } from './types'

export type RunHttpGateOptions = {
  maxConcurrent: number
  allowPrivateHttpHosts?: boolean
}

export async function runHttpGate(
  gate: HttpGate,
  options: RunHttpGateOptions,
): Promise<GateEvaluationResult> {
  const startedAt = Date.now()
  let parsed: URL

  try {
    parsed = new URL(gate.url)
  } catch {
    return skipResult('invalid_url', startedAt)
  }
  const protocolOk =
    parsed.protocol === 'https:' || (options.allowPrivateHttpHosts && parsed.protocol === 'http:')

  if (!protocolOk || parsed.username || parsed.password) {
    return skipResult('invalid_url', startedAt)
  }
  if (!options.allowPrivateHttpHosts && isPrivateOrLocalHostname(parsed.hostname)) {
    return skipResult('blocked_private_host', startedAt)
  }
  if (!tryAcquireGateSlot(options.maxConcurrent)) {
    return skipResult('concurrency_limit', startedAt)
  }

  const timeoutMs = clampGateTimeoutMs(gate.timeoutMs)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const method = gate.method ?? 'GET'
  const expectStatus = gate.expectStatus ?? 200

  try {
    const response = await fetch(parsed.toString(), {
      method,
      headers: gate.headers,
      redirect: 'manual',
      signal: controller.signal,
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

    if (method === 'HEAD' || !gate.expectBodyContains) {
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
    const matched = text.includes(gate.expectBodyContains)

    return {
      decision: matched ? 'pass' : 'skip',
      kind: 'http',
      reason: matched ? 'http_match' : 'body_mismatch',
      durationMs: Date.now() - startedAt,
      statusCode,
      outputBytes: bytes,
      truncated,
    }
  } catch (error) {
    const isAbort = (error as { name?: string })?.name === 'AbortError'

    return skipResult(isAbort ? 'timeout' : 'http_error', startedAt)
  } finally {
    clearTimeout(timer)
    releaseGateSlot()
  }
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

function skipResult(reason: string, startedAt: number): GateEvaluationResult {
  return {
    decision: 'skip',
    kind: 'http',
    reason,
    durationMs: Date.now() - startedAt,
  }
}
