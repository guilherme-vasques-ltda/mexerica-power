// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

export const MAX_DAILY_AUTO_SEND_LIMIT = 3
export const DEFAULT_DAILY_AUTO_SEND_LIMIT = 3
const MIN_DAILY_AUTO_SEND_LIMIT = 1
/** Highest value older apps still offer; it is accepted and saved as the current maximum. */
const LEGACY_MAX_DAILY_AUTO_SEND_LIMIT = 10

/** The cap that applies today, whatever an earlier version stored. */
export const effectiveDailyAutoSendLimit = (stored: number | undefined): number =>
  Math.min(stored ?? DEFAULT_DAILY_AUTO_SEND_LIMIT, MAX_DAILY_AUTO_SEND_LIMIT)

export const dailyAutoSendLimitSchema = z
  .number()
  .int()
  .min(MIN_DAILY_AUTO_SEND_LIMIT)
  .max(LEGACY_MAX_DAILY_AUTO_SEND_LIMIT)
  .transform(effectiveDailyAutoSendLimit)
