import { withContentRule } from '../../agent-prompt/content-rule'
import { withDelivery } from '../voice-tuning'

import { operatorInstructions } from './requests'
import { startOpenAILive } from './upstream/openai-live'
import { startReopening } from './upstream/reopening'

import type { OpenProviderSocket } from '../provider-socket'
import type { Pace } from '../voice-tuning'
import type { CallTicket } from './limits'
import type { UpstreamListener } from './upstream/types'

/** An opening that replaces a lost session gives up sooner: the person is waiting in silence. */
const REOPEN_TIMEOUT_MS = 6_000

export type OpenAICallOptions = {
  ticket: CallTicket
  key: string
  who: string[] | Promise<string[]>
  open: OpenProviderSocket | undefined
  /** The pace in use now, which a new session starts with. */
  pace: () => Pace | undefined
  /** Whether the call may still go on, asked before its text goes to a new session. */
  allowed: () => Promise<boolean>
  refuse: () => void
  check: () => Promise<unknown>
  onEvent: UpstreamListener
  signal: AbortSignal
}

/** GPT-Live for one call: its session, opened again with the call's own text when it is lost. */
export const startOpenAICall = ({
  ticket,
  key,
  who,
  open,
  pace,
  allowed,
  refuse,
  ...session
}: OpenAICallOptions) =>
  startReopening({
    ...session,
    open: async (listener, opening, before) => {
      if (before && !(await allowed().catch(() => false))) {
        refuse()
        throw new DOMException('Call access ended', 'AbortError')
      }
      const now = before && pace()
      const authorize = async () => {
        if (await allowed().catch(() => false)) return
        refuse()
        throw new DOMException('Call access ended', 'AbortError')
      }

      return startOpenAILive({
        key,
        model: ticket.model,
        voice: ticket.voice,
        instructions: Promise.resolve(who).then((lines) =>
          withDelivery(
            withContentRule(operatorInstructions(ticket.language, lines)),
            now ? { ...ticket.delivery, pace: now } : ticket.delivery,
          ),
        ),
        onEvent: listener,
        open,
        signal: opening,
        ...(before ? { before, authorize, timeoutMs: REOPEN_TIMEOUT_MS } : {}),
      })
    },
  })
