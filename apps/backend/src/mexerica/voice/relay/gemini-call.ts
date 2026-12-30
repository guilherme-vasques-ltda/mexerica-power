import { withContentRule } from '../../agent-prompt/content-rule'

import { RELAY_RATE } from './protocol'
import { geminiOperatorInstructions, instructions } from './requests'
import { startGeminiLive } from './upstream/gemini-live'

import type { OpenProviderSocket } from '../provider-socket'
import type { CallTicket } from './limits'
import type { UpstreamListener } from './upstream/types'

export type GeminiCallOptions = {
  ticket: CallTicket
  key: string
  who: string[] | Promise<string[]>
  open: OpenProviderSocket | undefined
  onEvent: UpstreamListener
  signal: AbortSignal
}

/** Gemini Live for one call, with its functions only when the person let it reach their Bot. */
export const startGeminiCall = async ({ ticket, who, ...session }: GeminiCallOptions) =>
  startGeminiLive({
    ...session,
    model: ticket.model,
    voice: ticket.voice,
    languageCode: ticket.language,
    inputRate: RELAY_RATE,
    instruction: withContentRule(
      ticket.bot
        ? geminiOperatorInstructions(ticket.language, await who, ticket.places)
        : instructions(ticket.language),
    ),
    functions: ticket.bot,
    places: ticket.places,
  })
