// MEP-1981: `/compact` is an action of the app in every chat, never a message. The server compacts
// the AI session behind the chat; only what it confirms is shown as done.
import { isNetworkError, parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { askToRenew } from './renewal'

import type { CompactionAnswer, CompactionResult } from '../../../shared/mexerica/compact'

/** The chat a composer writes to; without a session it is a conversation still to start. */
export type CompactScope = { teamId?: string; sessionId?: string; newChat?: boolean }

/** `alone` is the command; `mixed` starts with it but carries more, which would be lost. */
export function compactCommand(text: string, files = 0): 'alone' | 'mixed' | null {
  // An image in the draft is `[Image #N]` in its text, even glued to the command.
  const said = text.replace(/\[Image #\d+\]/g, ' ').trim()

  if (!/^\/compact(?:\s|$)/i.test(said)) return null

  return text.trim().toLowerCase() === '/compact' && files === 0 ? 'alone' : 'mixed'
}

export const compactAloneNotice = () => toast.info(t('Send /compact alone, without text or files.'))

function resultText(result: CompactionResult): string {
  switch (result) {
    case 'compacted':
      return t('Conversation compacted. Your messages are unchanged.')
    case 'renewed':
      return t(
        'The AI started a new session with the recent messages. Older details left its memory.',
      )
    case 'nothing':
      return t('There is nothing to compact yet.')
    case 'busy':
      return t('The AI is busy or waiting for you. Try again when it finishes.')
    case 'offline':
      return t('The AI is offline. Try again when it is back.')
    case 'unconfirmed':
      return t('The AI did not confirm the compaction.')
    // Asked about before it gets here.
    case 'confirm':
    case 'failed':
    default:
      return t('Could not compact the conversation. Try again.')
  }
}

function errorText(error: unknown): string {
  if (isNetworkError(error)) return t('Check your connection and try again.')
  switch (parseAtlasError(error).code) {
    case 'conversation_not_found':
      return t('There is nothing to compact yet.')
    case 'compaction_no_session':
      return t('No AI answers in this chat.')
    case 'compaction_not_owner':
      return t('Only the owner can compact this conversation.')
    // A server from before this route.
    case 'route_not_found':
      return t('Update the server to compact conversations.')
    case undefined:
    default:
      return t('Could not compact the conversation. Try again.')
  }
}

const showResult = (result: CompactionResult, name?: string) => {
  const text = name ? `${name}: ${resultText(result)}` : resultText(result)

  if (result === 'compacted') toast.success(text)
  else if (result === 'renewed' || result === 'nothing') toast.info(text)
  else toast.error(text)
}

const showResults = (results: CompactionAnswer['results'], group: boolean) => {
  for (const { title, result } of results) showResult(result, group ? title : undefined)
}

const running = new Set<string>()

export async function compactConversation({ teamId, sessionId, newChat }: CompactScope) {
  if (newChat) {
    toast.info(t('There is nothing to compact yet.'))

    return
  }
  if (!teamId || !sessionId) {
    toast.error(t('Only the owner can compact this conversation.'))

    return
  }
  toast.info(t('Compacting the conversation…'))
  if (running.has(sessionId)) return
  running.add(sessionId)
  try {
    let { results } = await window.api.mexericaCompact(sessionId, teamId)
    const group = results.length > 1

    // Asked again when the session changed, or the answer took too long.
    for (;;) {
      const asking = results.filter(({ result }) => result === 'confirm')

      showResults(
        results.filter(({ result }) => result !== 'confirm'),
        group,
      )
      if (asking.length === 0) return
      const names = group ? asking.flatMap(({ title }) => title ?? []) : []

      if (!(await askToRenew(sessionId, names))) {
        toast.info(t('Nothing changed. The conversation was not compacted.'))

        return
      }
      const renew = asking.flatMap(({ renewal }) => renewal ?? [])

      results = (await window.api.mexericaCompact(sessionId, teamId, renew)).results
    }
  } catch (error) {
    toast.error(errorText(error))
  } finally {
    running.delete(sessionId)
  }
}
