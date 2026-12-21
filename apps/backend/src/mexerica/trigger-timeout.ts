import { AppError } from '@/lib/errors'

export function parseTriggerTimeout(value: unknown): number | undefined
export function parseTriggerTimeout(value: unknown, clear: true): number | null | undefined
export function parseTriggerTimeout(value: unknown, clear?: true): number | null | undefined {
  if (value === undefined || (clear && value === null)) return value
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 30 || value > 1800)
    throw new AppError(400, 'invalid_request', 'timeoutSeconds must be an integer from 30 to 1800')

  return value
}

export function triggerTurnLimits(seconds: number | undefined, maxMs: number) {
  return seconds === undefined
    ? {}
    : { isolatedAutomation: true, triggerTimeoutMs: Math.min(seconds * 1000, maxMs) }
}

export class TriggerTimedOut extends Error {
  constructor() {
    super('The automation reached its time limit.')
  }
}
