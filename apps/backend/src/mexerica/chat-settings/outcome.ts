import { editableById, labelOf } from './catalog'
import { DECISION_WORDS, say } from './words'

import type { ScreenRequest } from './catalog'
import type { SettingProposal } from './store'
import type { Outcome } from './words'
import type { AgentConversation } from '@/lib/agent/db'

/** Sends a request through the app's own routes, as a person's app would. */
export type Dispatch = (path: string, init: RequestInit) => Promise<Response>

/** The app's language when it says it (header or `?locale=`), else the one the chat began in. */
export const localeOf = (
  c: { req: { header(name: string): string | undefined; query(name: string): string | undefined } },
  chat?: AgentConversation | null,
) => c.req.header('X-Atlas-Locale') ?? c.req.query('locale') ?? chat?.metadata?.locale

export function view(proposal: SettingProposal, locale: string | undefined, now: Date) {
  const expired =
    (proposal.status === 'open' && proposal.expiresAt <= now) ||
    (proposal.status === 'failed' && proposal.result?.code === 'expired')
  const shown = (display: string) =>
    editableById(proposal.setting)?.shownIn?.(display, locale) ?? display

  return {
    id: proposal._id.toHexString(),
    sessionId: proposal.sessionId,
    setting: proposal.setting,
    label: labelOf(proposal.setting, locale),
    target: proposal.targetName,
    before: shown(proposal.beforeDisplay),
    after: shown(proposal.afterDisplay),
    status: expired ? 'expired' : proposal.status,
    expiresAt: proposal.expiresAt.toISOString(),
    ...(proposal.decidedAt ? { decidedAt: proposal.decidedAt.toISOString() } : {}),
  }
}

/**
 * The card's answer, always written by the server: the person sees it in the conversation and the
 * Bot is woken with it, so it is plain words in the person's language. It names only the setting's
 * fixed label, never a value a person or a Bot typed: the values stay in the card, as data.
 */
export function decisionText(proposal: SettingProposal, outcome: Outcome, locale?: string): string {
  return say(DECISION_WORDS[outcome], locale).replace(
    '{setting}',
    labelOf(proposal.setting, locale),
  )
}

/** Runs the screen route with the headers that carry the person's own session. */
export async function runOnScreen(
  dispatch: Dispatch,
  request: ScreenRequest,
  header: (name: string) => string | undefined,
): Promise<{ status: number; code?: string }> {
  const headers = new Headers({ 'Content-Type': 'application/json' })

  for (const name of ['Authorization', 'X-Atlas-Client', 'X-Atlas-Locale']) {
    const value = header(name)

    if (value) headers.set(name, value)
  }
  try {
    const response = await dispatch(request.path, {
      method: request.method,
      headers,
      body: JSON.stringify(request.body),
    })

    if (response.ok) return { status: response.status }
    const error = (await response.json().catch(() => null)) as { error?: { code?: unknown } } | null
    const code = error?.error?.code

    return {
      status: response.status,
      ...(typeof code === 'string' ? { code: code.slice(0, 100) } : {}),
    }
  } catch {
    return { status: 500, code: 'dispatch_failed' }
  }
}
