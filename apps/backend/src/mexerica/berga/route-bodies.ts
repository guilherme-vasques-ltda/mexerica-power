import { z } from 'zod'

import { MAX_REPLY_CHARS } from './autopilot-deliver-safety'

const locale = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,35}$/u)
  .optional()

export const chat = z.object({ locale }).strict()
export const autopilotSendBody = z
  .object({ reply: z.string().max(MAX_REPLY_CHARS).optional(), locale })
  .strict()
export const ruleAnswer = z
  .object({
    revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    decision: z.enum(['enable', 'dismiss', 'revoke']),
  })
  .strict()
