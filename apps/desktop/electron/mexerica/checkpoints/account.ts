// The copies belong to one account (MEP-1305). Leaving it (a switch, a sign-out, a token the
// server refused) ends its rounds and erases its copies; at start, the copies of any account
// other than the one signed in go too, for a session that ended while the app was closed.
import { leaves } from '../../main/account-leave-core.ts'
import { ownerRef } from '../project-folders-core.ts'

import type { AccountContext, AuthSession } from '../../auth-session.ts'

export const ownerOf = (ctx: AccountContext) =>
  ctx.token && ctx.userId ? ownerRef(ctx.api, ctx.userId) : null

export type AccountHandlers = {
  cancel: () => void
  erase: (owner: string) => Promise<unknown>
  eraseOthers: (keep: string | null) => Promise<unknown>
}

export function followCheckpointAccounts(
  session: Pick<AuthSession, 'subscribe' | 'settled' | 'context'>,
  on: AccountHandlers,
) {
  let started = false
  const start = (ctx: AccountContext) => {
    if (started) return
    started = true
    void on.eraseOthers(ownerOf(ctx)).catch(() => {})
  }
  const stop = session.subscribe((next, prev) => {
    const was = ownerOf(prev)

    if (leaves(next, prev) && was) {
      on.cancel()
      void on.erase(was).catch(() => {})
    }
    start(next)
  })

  if (session.settled()) start(session.context())

  return stop
}
