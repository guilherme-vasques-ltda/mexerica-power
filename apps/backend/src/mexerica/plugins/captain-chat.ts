// The person's side chat with a captain of a Capy project linked to a Mexerica project (MEP-625).
// Only from the app, as the person: never a Bot, an agent or a CLI token, and nothing is kept.
import { config } from '@/config'

import { invalid, missing } from './contract'
import { call, take } from './overview'
import { cachedRead, forgetReads } from './read-cache'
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
  const credentials = async () => (await deps.store.credentials(scope, op.id)).token

  switch (op.kind) {
    case 'captains':
      return cachedRead(scope, op.id, 'captains', async () => {
        take(scope, op.id, 'captains')
        const token = await credentials()

        return { captains: await call(() => adapter.captains!(target, token), scope) }
      })
    case 'captainMessages': {
      // Each request to the service counts, a walk to the newest page included.
      const spend = () => take(scope, op.id, 'chat')
      const read = async () => {
        const token = await credentials()

        return call(
          () =>
            adapter.captainMessages!(target, token, op.captain, {
              ...(op.before ? { before: op.before } : {}),
              ...(op.after ? { after: op.after } : {}),
              spend,
            }),
          scope,
        )
      }

      // Opening the conversation keeps its last read; pages before and after are always asked.
      return op.before || op.after ? read() : cachedRead(scope, op.id, `chat:${op.captain}`, read)
    }
    case 'captainSend': {
      take(scope, op.id, 'send')
      take(scope, op.id, 'send')
      const token = await credentials()
      const sent = await call(
        () => adapter.captainSend!(target, token, op.captain, op.text, op.clientKey),
        scope,
      )

      forgetReads(scope, op.id)

      return sent
    }
    case 'captainStop': {
      take(scope, op.id, 'stop')
      take(scope, op.id, 'stop')
      const token = await credentials()

      await call(() => adapter.captainStop!(target, token, op.captain), scope)
      forgetReads(scope, op.id)

      return { stopped: true }
    }
    default:
      throw invalid()
  }
}
