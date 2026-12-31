import { t } from '../../i18n'
import { toast } from '../../components/ui/toast'
import { objectOf, payloadOf } from '../chat/tool-payload'
import { shortToolName } from '../tool-labels'

import { useMailState } from './queries'

import { FOLLOW_UP_TOOL } from '../../../shared/mexerica/mail-follow-ups'
import type { Message } from '../../components/agent/panel/model'
import type { FollowUpIntent, Mode } from '../../../shared/mexerica/mail-follow-ups'
import type { MailScope } from './client'

export const FOLLOW_UP_OPEN = 'mexerica:follow-up-open'
export type OpenFollowUp = { sessionId: string; intent: FollowUpIntent }

export function useFollowUpCommands(scope: MailScope | undefined, sessionId?: string) {
  const state = useMailState(scope ?? { teamId: '', userId: '' }, Boolean(scope))
  const supported = Boolean(scope && sessionId && state.data?.active && state.data.mail.followUps)

  if (!scope || !sessionId) return

  return (text: string, attachments: number): boolean | null => {
    const match = /^\/(compromissos|acompanhar)(?=\s|$)/iu.exec(text.trim())

    if (!match) return null
    if (text.trim().length !== match[0].length || attachments) {
      toast.info(t('Run the command by itself.'))

      return false
    }
    if (!supported) {
      toast.info(t('Email follow-ups are unavailable.'))

      return false
    }
    const intent: FollowUpIntent = {
      action: match[1]?.toLowerCase() === 'compromissos' ? 'list' : 'prepare',
    }

    window.dispatchEvent(
      new window.CustomEvent<OpenFollowUp>(FOLLOW_UP_OPEN, { detail: { sessionId, intent } }),
    )

    return true
  }
}

export function followUpOffer(message: Message | undefined): FollowUpIntent | undefined {
  if (message?.role !== 'assistant' || message.turnOrigin || message.stoppedByUser) return
  for (const part of message.parts.toReversed()) {
    if (
      part.type !== 'tool' ||
      part.state !== 'output-available' ||
      part.subagent ||
      part.parentToolUseId
    )
      continue
    const input = objectOf(part.input)
    const dispatched = input?.tool === FOLLOW_UP_TOOL
    const status = payloadOf(part.output)?.status

    if (shortToolName(part.toolName) !== FOLLOW_UP_TOOL && !dispatched) continue
    if (status === 'list_available') return { action: 'list' }
    if (status !== 'confirmation_required') continue
    const args = dispatched ? objectOf(input.arguments) : input
    const mode = (['mine', 'reply', 'approval'] as Mode[]).find((each) => each === args?.mode)

    return {
      action: 'prepare',
      mode,
      ...(typeof args?.reference === 'string' ? { reference: args.reference } : {}),
      ...(typeof args?.localTime === 'string' ? { localTime: args.localTime } : {}),
      ...(typeof args?.timeZone === 'string' ? { timeZone: args.timeZone } : {}),
    }
  }
}
