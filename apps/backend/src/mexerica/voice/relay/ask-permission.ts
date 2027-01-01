import { resolvePreviewDecision } from '@/lib/claude-code-preview/decision-waiter'
import { recordNativeCuaSummaryRead } from '@/lib/claude-code-preview/native-cua-summary-receipt'
import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'
import { UNNAMED } from '@/mexerica/dispatched-tool/permission-name'

import { yesNo } from './ask'
import { cardWords } from './card-words'
import { fieldsOf, inWords } from './reading'

import type { Known } from './ask'
import type { VoiceCall } from './chat'
import type { Field } from './reading'
import type { PreviewWait } from '@/lib/claude-code-preview/decision-waiter'

/** A call the Bot wants to make, asked with all it runs with, as the server keeps it. */

/** What a permission asks for, whole, or null when the server kept it cut or was never told it. */
function asked({ toolCall, nativeCuaSummary }: PreviewWait) {
  if (nativeCuaSummary)
    return { title: 'control your computer', fields: fieldsOf(nativeCuaSummary) }
  if (!toolCall) return null
  const { title, input } = toolCall
  const fields = fieldsOf(input)

  if (typeof input === 'string' || (title === UNNAMED && fields.length === 0)) return null
  const command = (input as { command?: unknown } | undefined)?.command

  // A command's title is the command, or what the Bot calls it: the command itself is read.
  if (command) return { title: 'run a command', fields }

  return { title: title.endsWith(DISPATCH_TOOL) ? 'use one of its own tools' : title, fields }
}

export function permission(call: VoiceCall, wait: PreviewWait): Known {
  const whole = asked(wait)

  return {
    id: wait.waitId,
    ...(whole
      ? { kind: 'yesno', ...whole }
      : { kind: 'screen', unread: true, title: wait.toolCall?.title ?? 'use a tool' }),
    rev: wait.toolCall?.input,
    reply: yesNo(async (yes) => {
      // The call just read the details out: that is this card's review.
      if (yes && wait.nativeCuaSummary) await recordNativeCuaSummaryRead(wait)

      return resolvePreviewDecision({
        userId: call.userId,
        sessionId: call.sessionId,
        waitId: wait.waitId,
        payload: { decision: yes ? 'approved' : 'rejected' },
      })
    }),
  }
}

/** An action in an app of a device, as its card shows it, while its words are kept. */
export async function appAction(
  id: string,
): Promise<Pick<Known, 'kind' | 'title' | 'fields' | 'unread'>> {
  const { operation, dateWarnings = [], ...rest } = (await cardWords(id)) ?? {}
  const warnings = dateWarnings.map((code): Field => [
    'date',
    inWords(code.replaceAll('_', ' ')),
    true,
  ])

  return operation
    ? { kind: 'yesno', title: operation, fields: [...fieldsOf(rest), ...warnings] }
    : { kind: 'screen', unread: true, title: 'act in an app of one of your devices' }
}
