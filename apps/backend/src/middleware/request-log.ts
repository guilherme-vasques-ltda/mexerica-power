// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { redactPath } from '@/mexerica/secrets/trace-url'
import { responseErrorCode } from '@/lib/errors'
import { trackInFlight } from '@/lib/event-loop-stall'
import { logEvent } from '@/lib/observability'
import { isOpenAIAsyncPath } from '@/mexerica/openai-async/privacy'
import { isSharedTaskPath } from '@/mexerica/shared-tasks/privacy'
import { isSkybergaVoiceVaultPath } from '@/mexerica/skyberga/voice-vault-privacy'

import type { MiddlewareHandler } from 'hono'

const SLOW_PROBE_MS = 1_000

// Orchestrators probe every few seconds: at rest, healthy answers would be most
// of the log. Failed and slow probes are the ones worth a line.
function isHealthyProbe(path: string, status: number, durationMs: number): boolean {
  return (
    (path === '/health' || path.startsWith('/health/')) &&
    status < 400 &&
    durationMs < SLOW_PROBE_MS
  )
}

export function requestLog(log: typeof logEvent = logEvent): MiddlewareHandler {
  return async (c, next) => {
    if (
      isSharedTaskPath(c.req.path) ||
      isOpenAIAsyncPath(c.req.path) ||
      isSkybergaVoiceVaultPath(c.req.path)
    ) {
      await next()

      return
    }
    const startedAt = Date.now()
    const served = trackInFlight(c.req.method, redactPath(c.req.path))

    try {
      await next()
    } finally {
      served()
      const durationMs = Date.now() - startedAt

      // No early `return`: inside `finally` it would swallow an error from next().
      if (!isHealthyProbe(c.req.path, c.res.status, durationMs)) {
        const requestId: unknown = c.get('requestId')
        // Set by the auth middleware inside next(); answers "who did this?" for
        // actions like pausing a Box, which leave no other record.
        const userId: unknown = c.get('userId')
        // Set by an MCP mount for `tools/call`: the path alone is the same for every tool.
        const toolName: unknown = c.get('toolName')

        log('info', 'http.request', {
          request_id: typeof requestId === 'string' ? requestId : undefined,
          user_id: typeof userId === 'string' ? userId : undefined,
          method: c.req.method,
          path: redactPath(c.req.path),
          tool_name: typeof toolName === 'string' ? toolName : undefined,
          status: c.res.status,
          error_code: c.res.status >= 400 ? responseErrorCode(c) : undefined,
          duration_ms: durationMs,
          // e.g. "nuphos-desktop/0.15.0" — without it, "is this user's client too
          // old?" is unanswerable from logs (3c2e03db post-mortem blind spot).
          client_version: c.req.header('X-Atlas-Client') ?? undefined,
        })
      }
    }
  }
}
