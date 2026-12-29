// MEP-1739: what a turn left for the person, read from its stored parts.
import { toolNameOf } from '@/lib/agent/db/transcript-tool-output'
import { isEmptyTurnText } from '@/lib/claude-code-preview/empty-turn'
import { isRestartedToolText } from '@/mexerica/turn-restart/tool-text'

type ToolCall = { state?: string; input?: unknown; errorText?: string }

/** Tools that already put something before someone, or leave the turn waiting for what comes back. */
const HANDS_OVER = new RegExp(
  `(?:^|[^a-z])(?:${[
    'send_message_to_thread',
    'report_task',
    'channel_post',
    'send_to_bot',
    'ask_bot',
    'create_thread',
    'send_chat_message',
    String.raw`(?:slack|lark|discord|telegram|whatsapp)_(?:post|reply|send)\w*`,
    'render_(?:ui|chart|artifact)',
    'plan_create',
    'database_change_propose',
    'propose_permission_grant',
    'request_user_decision',
    'loop_schedule',
    'schedulewakeup',
    'monitor',
  ].join('|')})$`,
  'iu',
)
/** The agent's own bookkeeping: no work a person would wait to hear about. */
const BOOKKEEPING = /(?:^|[^a-z])(?:skill|plan_update|plan_get|todowrite)$/iu
/** How a restart or a dropped connection leaves a call: it may have gone through. */
const UNCONFIRMED = 'before this tool reported back'

const callsOf = (parts: readonly unknown[]) =>
  parts.flatMap((part) => {
    if (!part || typeof part !== 'object') return []
    const name = toolNameOf(part as Record<string, unknown>)

    return name === null ? [] : [{ name, call: part as ToolCall }]
  })

// Only standalone acknowledgements. A time, a result, or an extra sentence may be the answer.
const checking = [
  /^vou (?:conferir|verificar|checar)(?: e (?:te aviso|volto|trago o resultado))?[.!…]*$/iu,
  /^i(?:['’]ll| will) (?:check|take a look)(?: and (?:get back to you|report back))?[.!…]*$/iu,
  /^voy a (?:revisar|comprobar|verificar)(?: y te aviso)?[.!…]*$/iu,
]

/** Whether the turn wrote an answer. What Codex marks as progress along the way is not one. */
export function wroteReply(parts: readonly unknown[], requireResult = false): boolean {
  let lookupFinished = false

  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i]

    if (!part || typeof part !== 'object') continue
    const { type, text, phase, state } = part as Record<string, unknown>

    if (
      type === 'text' &&
      typeof text === 'string' &&
      phase !== 'commentary' &&
      !isEmptyTurnText(text)
    ) {
      if (
        (!requireResult && !lookupFinished) ||
        !checking.some((pattern) => pattern.test(text.trim()))
      )
        return true
    } else if (state === 'output-available') {
      const name = toolNameOf(part as Record<string, unknown>)

      if (name && /^(?:Read|Grep|Glob|WebSearch|WebFetch)$/iu.test(name)) lookupFinished = true
    }
  }

  return false
}

/** Whether something else already stands for the answer, or is still on its way. */
export function handedOver(parts: readonly unknown[]): boolean {
  return callsOf(parts).some(({ name, call }) => {
    if (call.state === 'input-available') return true
    if ((call.input as { run_in_background?: unknown } | undefined)?.run_in_background === true)
      return true

    return (
      HANDS_OVER.test(name) &&
      (call.state !== 'output-error' ||
        call.errorText?.includes(UNCONFIRMED) === true ||
        isRestartedToolText(call.errorText))
    )
  })
}

export const didWork = (parts: readonly unknown[]) =>
  callsOf(parts).some(({ name }) => !BOOKKEEPING.test(name))
