// Keeps an opened Vault item while its turn runs, and takes it back when nothing else did (MEP-3002).
import { agentConversations } from '@/lib/agent/db/shared'
import { isActiveTeamMember } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { items as vaultItems } from '@/lib/vault'
import { getVaultItemForComputer } from '@/lib/vault-computer'

import { turnAsked } from '../chrome-extension/turn-asked'
import { passesShared, vaultGate } from '../projects/vault/gate'

import { closeVaultOpenings, openingHost } from './close'
import { indexVaultOpenings, vaultOpenings } from './store'

import type { VaultOpening } from './store'

const TICK_MS = 30_000
const RENEW_EVERY_MS = 2 * 60_000
/** What a computer keeps an item for on its own (VAULT_FILE_TTL_MS in the Desktop). */
const LASTS_MS = 10 * 60_000
const BATCH = 20

type AtWork = 'yes' | 'no' | 'unknown'

/** Whether the conversation's Agent is at work, on this server, another one, or on its own. */
async function atWork(sessionId: string): Promise<AtWork> {
  const [{ hasActiveAgentRunForSession }, { conversationExecutionState }, conversation] =
    await Promise.all([
      import('@/lib/agent/run-admission'),
      import('@/lib/claude-code-preview/session-execution-state'),
      agentConversations().findOne({ sessionId }),
    ])

  if (!conversation) return 'no'
  if (await hasActiveAgentRunForSession(conversation.userId, sessionId)) return 'yes'
  const { state } = await conversationExecutionState(conversation)

  if (state === 'active') return 'yes'

  // Any other state may only mean that it did not answer.
  return state === 'idle' ? 'no' : 'unknown'
}

/** Whether its owner still shares it with that computer: the computer's own question when it opens one. */
async function stillShared(computer: VaultOpening['computer'], owner: string, name: string) {
  try {
    await getVaultItemForComputer(owner, computer, name)

    return true
  } catch (error) {
    if (error instanceof AppError) return false
    throw error
  }
}

/** The rule it was opened under, asked again. */
export async function stillMay(opening: VaultOpening): Promise<boolean> {
  const { userId, teamId, sessionId, itemId, computer } = opening
  const [now, item] = await Promise.all([
    turnAsked({ userId, sessionId }),
    vaultItems().findOne({ _id: itemId }, { projection: { userId: 1, name: 1 } }),
  ])

  if (now.key !== opening.turnKey || !item) return false
  const passes = await Promise.all([
    stillShared(computer, item.userId, item.name),
    isActiveTeamMember(userId, teamId),
    isActiveTeamMember(item.userId, teamId),
  ])

  if (passes.includes(false)) return false
  const turn = { userId, teamId, sessionId }

  if (opening.alone && !now.alone)
    return passesShared(turn, { owner: item.userId, item: item.name })
  const gate = await vaultGate(turn)

  return !gate || (await gate.items([{ owner: item.userId, item: item.name }]))[0] === true
}

async function look(
  opening: VaultOpening,
  now: Date,
  host: typeof openingHost,
  atWorkNow: typeof atWork,
) {
  const known = await agentConversations().findOne(
    { sessionId: opening.sessionId },
    { projection: { _id: 1 } },
  )

  if (!known) {
    await closeVaultOpenings([opening], host)
    await vaultOpenings().deleteOne({ _id: opening._id })

    return
  }
  const working =
    !opening.closing && (await stillMay(opening)) ? await atWorkNow(opening.sessionId) : 'no'

  // It is not renewed while nothing tells, and runs out.
  if (working === 'unknown' && now.getTime() - opening.renewedAt.getTime() < LASTS_MS) return
  if (working !== 'yes') {
    await closeVaultOpenings([opening], host)

    return
  }
  if ((await host.state(opening.computer)) === 'offline') return
  if (await host.renew(opening))
    await vaultOpenings().updateOne({ _id: opening._id }, { $set: { renewedAt: now } })
  else await closeVaultOpenings([opening], host)
}

/** After its owner takes an item away: what it opened goes now. Answers how many did not confirm. */
export async function closeNoLongerAllowed(itemId: string, host = openingHost): Promise<number> {
  const rows = await vaultOpenings().find({ itemId }).toArray()
  // What cannot be told now is asked again by the sweep.
  const over = await Promise.all(
    rows.map((row) =>
      stillMay(row).then(
        (may) => !may,
        () => false,
      ),
    ),
  )

  return (
    await closeVaultOpenings(
      rows.filter((_, at) => over[at]),
      host,
    )
  ).length
}

export async function sweepVaultOpenings(
  now = new Date(),
  host = openingHost,
  working = atWork,
): Promise<void> {
  const due = { checkedAt: { $lte: new Date(now.getTime() - RENEW_EVERY_MS) } }

  for (;;) {
    const rows = await vaultOpenings().find(due).sort({ checkedAt: 1 }).limit(BATCH).toArray()

    if (rows.length === 0) return
    await Promise.all(
      rows.map(async ({ _id }) => {
        // One server at a time takes each.
        const opening = await vaultOpenings().findOneAndUpdate(
          { _id, ...due },
          { $set: { checkedAt: now } },
        )

        if (!opening) return
        await look(opening, now, host, working).catch((error: unknown) => {
          logError('mexerica.vault_openings.check_failed', error, { session_id: opening.sessionId })
        })
      }),
    )
  }
}

let timer: ReturnType<typeof setInterval> | undefined
let sweeping = false

export function startVaultOpeningSweep(): void {
  if (timer) return
  const failed = (error: unknown) => {
    logError('mexerica.vault_openings.sweep_failed', error)
  }

  indexVaultOpenings().catch(failed)
  timer = setInterval(() => {
    if (sweeping) return
    sweeping = true
    sweepVaultOpenings()
      .catch(failed)
      .finally(() => {
        sweeping = false
      })
  }, TICK_MS)
  timer.unref()
}

export function stopVaultOpeningSweep(): void {
  clearInterval(timer)
  timer = undefined
}
