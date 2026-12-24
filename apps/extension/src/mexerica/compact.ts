// MEP-1981: `/compact` is an action of the app in every chat, never a message, as on Desktop. The
// server compacts the AI session behind the chat; only what it confirms is shown as done.
import { MexericaApiError } from '../api/mexerica-client'
import { t } from '../shared/i18n'

import type { MexericaClient } from '../api/mexerica-client'
import type { MessageKey } from '../shared/i18n'

const RESULTS: Record<string, MessageKey> = {
  compacted: 'compactDone',
  renewed: 'compactRenewed',
  nothing: 'compactNothing',
  busy: 'compactBusy',
  offline: 'compactOffline',
  unconfirmed: 'compactUnconfirmed',
}
const REFUSALS: Record<string, MessageKey> = {
  conversation_not_found: 'compactNothing',
  compaction_no_session: 'compactNoAi',
  compaction_not_owner: 'compactNotOwner',
  // A server from before this route.
  route_not_found: 'compactOldServer',
}

/** `alone` is the command; `mixed` starts with it but carries more, which would be lost. */
export function compactCommand(text: string, attached = 0): 'alone' | 'mixed' | null {
  if (!/^\/compact(?:\s|$)/i.test(text.trim())) return null

  return text.trim().toLowerCase() === '/compact' && attached === 0 ? 'alone' : 'mixed'
}

/** `ask` gets the Bots of a group that would restart, and resolves to the person's answer. */
export async function compactConversation(
  client: Pick<MexericaClient, 'compactConversation'>,
  sessionId: string,
  teamId: string,
  ask: (names: string[]) => Promise<boolean>,
): Promise<string> {
  try {
    let { results } = await client.compactConversation(sessionId, teamId)

    if (!results.length) return t('compactFailed')
    const group = results.length > 1
    const lines: string[] = []

    // Asked again when the session changed, or the answer took too long.
    for (;;) {
      const asking = results.filter(({ result }) => result === 'confirm')

      for (const { title, result } of results) {
        if (result === 'confirm') continue
        const text = t(RESULTS[result] ?? 'compactFailed')

        lines.push(group && title ? `${title}: ${text}` : text)
      }
      if (!asking.length) return lines.join('\n')
      if (!(await ask(group ? asking.flatMap(({ title }) => title ?? []) : [])))
        return [...lines, t('compactUnchanged')].join('\n')
      const renew = asking.flatMap(({ renewal }) => renewal ?? [])

      results = (await client.compactConversation(sessionId, teamId, renew)).results
    }
  } catch (error) {
    // What `fetch` throws when it cannot reach the server.
    if (error instanceof TypeError && /fetch|network/i.test(error.message))
      return t('compactConnection')
    const code = error instanceof MexericaApiError ? error.code : undefined

    return t((code && REFUSALS[code]) || 'compactFailed')
  }
}

/** The question before a new AI session, which nothing undoes. */
export function renewalCard(names: string[], answer: (yes: boolean) => void): HTMLElement {
  const line = (className: string, text: string) => {
    const div = document.createElement('div')

    div.className = className
    div.textContent = text

    return div
  }
  const button = (style: string, text: string, yes: boolean) => {
    const element = document.createElement('button')

    element.type = 'button'
    element.className = `mx-btn ${style} mx-btn-sm`
    element.textContent = text
    element.addEventListener('click', () => answer(yes))

    return element
  }
  const card = line('action-card', '')
  const buttons = line('action-card-btns', '')

  card.setAttribute('role', 'group')
  card.setAttribute('aria-label', t('compactConfirmTitle'))
  buttons.append(
    button('mx-btn-ghost', t('annotateCancel'), false),
    button('mx-btn-primary', t('compactConfirm'), true),
  )
  card.append(
    line('action-card-title', t('compactConfirmTitle')),
    ...(names.length ? [line('action-card-detail', names.join(', '))] : []),
    line('action-card-detail', t('compactConfirmBody')),
    buttons,
  )

  return card
}
