import { labelOf } from './catalog'

import type { ScreenRequest } from './catalog'
import type { SettingProposal } from './store'

/** Sends a request through the app's own routes, as a person's app would. */
export type Dispatch = (path: string, init: RequestInit) => Promise<Response>

export function view(proposal: SettingProposal, locale: string | undefined, now: Date) {
  const expired = proposal.status === 'open' && proposal.expiresAt <= now

  return {
    id: proposal._id.toHexString(),
    sessionId: proposal.sessionId,
    setting: proposal.setting,
    label: labelOf(proposal.setting, locale),
    target: proposal.targetName,
    before: proposal.beforeDisplay,
    after: proposal.afterDisplay,
    status: expired ? 'expired' : proposal.status,
    expiresAt: proposal.expiresAt.toISOString(),
    ...(proposal.decidedAt ? { decidedAt: proposal.decidedAt.toISOString() } : {}),
  }
}

/** What the Bot is told about the card, always written by the server. */
export function decisionText(
  proposal: SettingProposal,
  outcome: 'done' | 'failed' | 'refused' | 'expired' | 'changed',
): string {
  const what = `${proposal.setting} (${proposal.targetName}) from "${proposal.beforeDisplay}" to "${proposal.afterDisplay}"`

  switch (outcome) {
    case 'done':
      return `The person authorized changing ${what} in the card, and it is done.`
    case 'refused':
      return `The person chose to keep ${proposal.setting} (${proposal.targetName}) as it is: nothing changed.`
    case 'expired':
      return 'The proposal expired before it was authorized: nothing changed. Propose it again if they still want it.'
    case 'changed':
      return `${proposal.setting} (${proposal.targetName}) changed since you proposed it: nothing changed. Read it again and propose anew if they still want it.`
    case 'failed':
      return `The person authorized changing ${what}, but Mexerica refused the change: nothing changed. Tell them to try it in the app's settings.`
  }
}

/** Runs the screen route with the headers that carry the person's own session. */
export async function runOnScreen(
  dispatch: Dispatch,
  request: ScreenRequest,
  header: (name: string) => string | undefined,
): Promise<{ status: number; code?: string }> {
  const headers = new Headers({ 'Content-Type': 'application/json' })

  for (const name of ['Authorization', 'Cookie', 'X-Atlas-Client', 'X-Atlas-Locale']) {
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
