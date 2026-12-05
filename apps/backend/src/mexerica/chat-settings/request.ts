import { z } from 'zod'

import { AppError } from '@/lib/errors'

export const chatSettingsRequest = z
  .strictObject({
    proposalId: z
      .string()
      .regex(/^[0-9a-f]{24}$/u)
      .describe('The proposalId mexerica_settings_propose returned.'),
  })
  .describe(
    'With category `preference`: draw the authorization card for a settings change proposed with mexerica_settings_propose. ' +
      'It shows the value before and after, and the change runs only if the person authorizes it there. ' +
      'Still write `body` and two `options` (authorize / keep as is) in their language: an app that cannot draw this card asks them as a plain question, and that answer changes nothing.',
  )

export type ChatSettingsRequest = z.infer<typeof chatSettingsRequest>

/** The request's card as its record keeps it; nothing without one. */
export function chatSettingsOf(input: Record<string, unknown>): {
  mexericaSettings?: ChatSettingsRequest
} {
  if (input.mexericaSettings === undefined) return {}
  const parsed = chatSettingsRequest.safeParse(input.mexericaSettings)

  return parsed.success ? { mexericaSettings: parsed.data } : {}
}

/** What an app sends to decide a card: the conversation and the open request it answers. */
export const decisionBody = z.strictObject({
  sessionId: z.string().min(1).max(200),
  requestId: z.string().min(1).max(200),
})

export const proposalId = z.string().regex(/^[0-9a-f]{24}$/u)

export const notMember = () =>
  new AppError(403, 'chat_settings_not_member', 'You are no longer in this team')
