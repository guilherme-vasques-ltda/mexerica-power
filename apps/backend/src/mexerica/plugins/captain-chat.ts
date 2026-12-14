// The person's side chat with a captain of a Capy project linked to a Mexerica project (MEP-625).
// Only from the app, as the person: never a Bot, an agent or a CLI token, and nothing is kept.
import { config } from '@/config'

import { invalid, missing } from './contract'
import { call, take } from './overview'
import { allowed } from './service'

import type { ChatOp, Operation, Scope } from './contract'
import type { Services } from './service'

export const isChatOp = (op: Operation): op is ChatOp =>
  op.kind === 'captains' ||
  op.kind === 'captainMessages' ||
  op.kind === 'captainSend' ||
  op.kind === 'captainStop'

/** The person's own Capy connection, linked to a project. What the key may do, Capy decides. */
async function chatOn(deps: Services, scope: Scope, id: string) {
  // Behind the Projects area, like the project link: off, the chat is not there at all.
  if (!config.projectsArea) throw missing()
  const connection = (await allowed(deps, scope)).find((c) => c.id === id)
  const adapter = connection && deps.adapters[connection.target.provider]

  if (
    !connection ||
    !adapter?.captains ||
    connection.target.provider !== 'capy' ||
    !connection.mexericaProjectId
  )
    throw missing()

  return { target: connection.target, adapter }
}

export async function captainChat(deps: Services, scope: Scope, op: ChatOp) {
  if (op.kind === 'captainMessages' && op.before && op.after) throw invalid()
  const { target, adapter } = await chatOn(deps, scope, op.id)
  const kind =
    op.kind === 'captains'
      ? 'captains'
      : op.kind === 'captainMessages'
        ? 'chat'
        : op.kind === 'captainSend'
          ? 'send'
          : 'stop'

  // What one call may ask of the service: a header and a page, or a walk to the newest page.
  const requests =
    op.kind === 'captains' ? 1 : op.kind === 'captainMessages' && !op.before && !op.after ? 12 : 2

  for (let left = requests; left > 0; left--) take(scope, op.id, kind)
  const { token } = await deps.store.credentials(scope, op.id)

  switch (op.kind) {
    case 'captains':
      return { captains: await call(() => adapter.captains!(target, token)) }
    case 'captainMessages':
      return call(() =>
        adapter.captainMessages!(target, token, op.captain, {
          ...(op.before ? { before: op.before } : {}),
          ...(op.after ? { after: op.after } : {}),
        }),
      )
    case 'captainSend':
      return call(() => adapter.captainSend!(target, token, op.captain, op.text, op.clientKey))
    case 'captainStop':
      await call(() => adapter.captainStop!(target, token, op.captain))

      return { stopped: true }
    default:
      throw invalid()
  }
}
