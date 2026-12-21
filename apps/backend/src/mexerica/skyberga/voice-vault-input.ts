import { z } from 'zod'

import { isSkybergaGrant } from '../../../../../packages/skyberga/src/v1.4.ts'

import { voiceSdp } from './voice-vault-openai'

import type { SkybergaGrant } from '../../../../../packages/skyberga/src/v1.4.ts'

export const id = z.string().regex(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/)
export const offerSchema = z.strictObject({
  grant: z.custom<SkybergaGrant>(isSkybergaGrant),
  config: z.strictObject({
    provider: z.literal('openai_live'),
    credentialSource: z.literal('voice_connection'),
    voiceEnabled: z.literal(true),
    videoEnabled: z.literal(false),
    maxFps: z.literal(0),
    bargeInBudgetMs: z.number().positive().max(50).optional(),
  }),
  streamId: id,
})
export const callSchema = offerSchema.extend({
  offerId: id,
  consent: z.literal(true),
  sdp: z.custom<string>(voiceSdp),
})

export type OfferInput = z.infer<typeof offerSchema>
