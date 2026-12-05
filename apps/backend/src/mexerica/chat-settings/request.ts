import { z } from 'zod'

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
