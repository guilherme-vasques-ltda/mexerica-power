// What happens to Todoist's answer: its code becomes tokens, and the tokens an account.
import { openCalendar } from '../google-calendar/seal'

import { currentUser } from './api'
import { todoistCallbackUri } from './availability'
import { forgetClient } from './clients'
import { canWrite, revokeGrant } from './connections'
import { TodoistError } from './http'
import { exchangeCode } from './oauth'
import { pendingContext } from './store'

import type { TodoistClient } from './oauth'
import type { TodoistAccount, TodoistGrant, TodoistPending } from './store'
import type { TodoistDeps } from './tokens'

export type Secret = { verifier: string; client: TodoistClient }
export type Approved = { grant: TodoistGrant; account: TodoistAccount }

/** Trades Todoist's code for tokens and reads whose account it is. */
export async function approve(
  pending: TodoistPending,
  code: string,
  deps: TodoistDeps,
  now: number,
): Promise<Approved | { error: string }> {
  const redirectUri = todoistCallbackUri()!
  const { verifier, client } = JSON.parse(
    openCalendar(pending.secret, pendingContext(pending._id, 'secret')),
  ) as Secret
  let grant: TodoistGrant

  try {
    const tokens = await exchangeCode(client, { code, redirectUri, verifier }, deps.fetch, now)

    grant = { ...tokens, client }
  } catch (error) {
    if (
      error instanceof TodoistError &&
      ['invalid_client', 'incorrect_application_credentials'].includes(error.reason)
    ) {
      await forgetClient(pending.purpose, redirectUri)
    }

    return { error: 'todoist_exchange_failed' }
  }
  // Todoist lets the person pick read-only access: useful to a Bot, useless to a two-way sync.
  if (pending.purpose === 'sync' && !canWrite(grant)) {
    await revokeGrant(grant, deps)

    return { error: 'todoist_read_only' }
  }
  try {
    const user = await currentUser({ token: grant.accessToken, fetch: deps.fetch })

    return {
      grant,
      account: {
        subject: user.id,
        email: user.email.slice(0, 254),
        name: (user.full_name ?? '').slice(0, 200),
      },
    }
  } catch {
    await revokeGrant(grant, deps)

    return { error: 'todoist_exchange_failed' }
  }
}
