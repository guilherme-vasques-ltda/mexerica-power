// How often search by meaning fell back to words in this process. Counts only,
// never the query, the memory text, the person or the installation path.
import { logEvent } from '@/lib/observability'

import { watchEncoderFailure } from './encoder'

const LOG_EVERY_MS = 10 * 60_000
let total = 0
let unreported = 0
let loggedAt = -Infinity

export function reportEncoderFailures() {
  watchEncoderFailure(() => logEvent('warn', 'memory.semantic_unavailable'))
}

export function noteSemanticFallback(now = Date.now()) {
  total++
  unreported++
  if (now - loggedAt < LOG_EVERY_MS) return
  logEvent('warn', 'memory.semantic_fallback', { fallbacks: unreported, total })
  loggedAt = now
  unreported = 0
}
