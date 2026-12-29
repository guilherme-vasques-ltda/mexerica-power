import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { checkCorrection } from './correction'
import { RESEARCH_SERVICES } from './services'

import type { ResearchRouteDeps } from './routes'
import type { AuthedEnv } from '@/mexerica/bot-storage/access'
import type { Context } from 'hono'

const id = z.string().regex(/^[\w-]{1,128}$/u)
const claim = z
  .string()
  .trim()
  .min(1)
  .max(1_000)
  .regex(/^[^\r\n]+$/u)
const input = z
  .object({
    teamId: id,
    botId: id,
    attempt: z.string().regex(/^\d{13}-[\da-f-]{36}$/u),
    document: z
      .object({
        id,
        version: z.number().int().positive().safe(),
        sequence: z.number().int().positive().safe(),
      })
      .strict(),
    claim,
    sourceUrl: z.string().trim().url().max(2048),
    service: z.enum(RESEARCH_SERVICES),
    correction: claim.optional(),
  })
  .strict()

export async function correctionRequest(c: Context<AuthedEnv>, deps: ResearchRouteDeps) {
  const feature = deps.correction

  if (!feature?.available()) throw new AppError(404, 'not_found', 'Correction check unavailable')
  const parsed = input.safeParse(await c.req.json().catch(() => null))

  if (!parsed.success) throw new AppError(422, 'invalid_input', 'Invalid correction check')
  const { botId, teamId, ...request } = parsed.data
  const bot = await deps.ownedBot(c, botId)

  if (!bot || bot.archived || bot.teamId !== teamId)
    throw new AppError(404, 'not_found', 'Agent unavailable')

  return c.json(await checkCorrection(feature.deps, { ...bot, sessionId: bot.botId }, request))
}
