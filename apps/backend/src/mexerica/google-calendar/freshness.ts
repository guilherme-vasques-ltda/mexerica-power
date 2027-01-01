// When each calendar was last read, and why one could not be: told to the person in the app, never
// to a Bot.
import { AppError } from '@/lib/errors'

export type ReadFailure = 'reconnect' | 'rate_limited' | 'failed'

export type SourceReading = { readAt?: string; reason?: ReadFailure }

export function readFailure(error: unknown): ReadFailure {
  const code = error instanceof AppError ? error.code : undefined

  if (code === 'google_calendar_reconnect') return 'reconnect'

  return code === 'google_calendar_rate_limited' ? 'rate_limited' : 'failed'
}

export function withoutReading<T extends SourceReading>(source: T): T {
  const { readAt: _readAt, reason: _reason, ...rest } = source

  return rest as T
}
