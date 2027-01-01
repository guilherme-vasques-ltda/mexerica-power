// A turn and the Vault items open for it (MEP-3002).
import { randomBytes } from 'node:crypto'

import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { items as vaultItems } from '@/lib/vault'
import { ERROR_COPY, localizedErrorMessage, normalizeLanguage } from '@/mexerica/error-copy'

import { writtenByAgent } from '../chrome-extension/agent-wrote'
import { turnAsked } from '../chrome-extension/turn-asked'

import { closeVaultOpenings, openingHost } from './close'
import { sharedWithAll } from './shared'
import { openingsOnRecord } from './store'

import type { VaultOpening } from './store'
import type { MessageMetadata } from '@/lib/agent/message-metadata'

type Turn = {
  userId: string
  conversationOwnerUserId?: string
  teamId: string
  sessionId: string
}
type Computer = VaultOpening['computer']
type Asked = Awaited<ReturnType<typeof turnAsked>>

const STILL_OPEN = 'vault_key_still_open'
const TRIES = 3
const TRY_EVERY_MS = 2_000
const MAX_ABOVE = 20

const over = () =>
  new AppError(
    409,
    'vault_opening_over',
    'The request that asked for this Vault item ended, or someone else wrote in it. Open it again if it is still needed.',
  )

/** In doubt it is someone else: the Agent acts as its owner whoever wrote. */
const samePerson = (opening: VaultOpening, turn: Turn, now: Asked) =>
  opening.alone && now.alone && opening.userId === turn.userId

/** Opens an item for the running turn. `open` gets its number, or none for an app too old for it. */
export async function openForTurn(
  turn: Turn,
  computer: Computer,
  ref: { owner: string; item: string },
  open: (opening?: string) => Promise<string>,
  host = openingHost,
): Promise<string> {
  const record = openingsOnRecord()

  if (!record || (await host.state(computer)) === 'old') return open()
  const [began, item] = await Promise.all([
    turnAsked(turn),
    vaultItems().findOne({ userId: ref.owner, name: ref.item }, { projection: { _id: 1 } }),
  ])

  if (!item) throw new AppError(404, 'not_found', 'This item is not shared with this computer')
  const now = new Date()
  const opening: VaultOpening = {
    _id: randomBytes(16).toString('hex'),
    teamId: turn.teamId,
    sessionId: turn.sessionId,
    turnKey: began.key,
    userId: turn.userId,
    computer: { userId: computer.userId, deviceId: computer.deviceId },
    itemId: item._id,
    alone: began.alone,
    openedAt: now,
    checkedAt: now,
    renewedAt: now,
  }
  const stillOn = async () => {
    const [current, row] = await Promise.all([
      turnAsked(turn),
      record.findOne({ _id: opening._id }, { projection: { closing: 1 } }),
    ])

    if (!row || row.closing || current.key !== began.key || (began.alone && !current.alone))
      throw over()
  }

  // On record before the computer hears of it, so whatever ends the turn finds it.
  await record.insertOne(opening)
  try {
    await stillOn()
    const path = await open(opening._id)

    await stillOn()

    return path
  } catch (error) {
    // Also when it did not answer: it may still write the file, unless it is told not to.
    await closeVaultOpenings([opening], host)
    throw error
  }
}

/** The turn ended. What a computer does not confirm now is asked again by the sweep. */
export async function endVaultTurn(
  sessionId: string,
  turnKey: string | null,
  host = openingHost,
): Promise<void> {
  const record = openingsOnRecord()

  if (!record) return
  try {
    await closeVaultOpenings(await record.find({ sessionId, turnKey }).toArray(), host)
  } catch (error) {
    logError('mexerica.vault_openings.turn_end_failed', error, { session_id: sessionId })
  }
}

/** The same for a server that carried a turn on, unless another one took the turn over from it. */
export async function endCarriedVaultTurn(
  sessionId: string,
  turnKey: string,
  host = openingHost,
): Promise<void> {
  if (!openingsOnRecord()) return
  try {
    const goesOn = await agentConversations().findOne(
      {
        sessionId,
        $or: [
          { 'claudeCodePreviewContext.activeTurnKey': turnKey },
          { 'claudeCodePreviewContext.handedOffTurnKey': turnKey },
        ],
      },
      { projection: { _id: 1 } },
    )

    if (goesOn) return
  } catch (error) {
    // The sweep asks again.
    logError('mexerica.vault_openings.turn_end_failed', error, { session_id: sessionId })

    return
  }
  await endVaultTurn(sessionId, turnKey, host)
}

/** The conversations `sessionId` works under: what is done for it is done within their reach. */
async function above(sessionId: string): Promise<Set<string>> {
  const found = new Set<string>()
  let at: string | undefined = sessionId

  while (at && found.size < MAX_ABOVE) {
    const row: { parentSessionId?: string; botTopicOf?: string } | null =
      await agentConversations().findOne(
        { sessionId: at },
        { projection: { parentSessionId: 1, botTopicOf: 1 } },
      )

    at = row?.parentSessionId ?? row?.botTopicOf
    if (!at || found.has(at)) break
    found.add(at)
  }

  return found
}

/** Takes back what other turns left within this one's reach, and answers what is still someone else's. */
async function othersLeft(turn: Turn, among: VaultOpening[], now: Asked, host = openingHost) {
  const elsewhere = among.some(({ sessionId }) => sessionId !== turn.sessionId)
  const up = elsewhere ? await above(turn.sessionId) : new Set<string>()
  const left = await closeVaultOpenings(
    among.filter((opening) =>
      opening.sessionId === turn.sessionId
        ? opening.closing || opening.turnKey !== now.key
        : opening.closing && up.has(opening.sessionId),
    ),
    host,
  )

  const theirs = left.filter((opening) => !samePerson(opening, turn, now))
  const shared = await Promise.all(
    theirs.map((opening) => sharedWithAll(opening, turn.sessionId).catch(() => false)),
  )

  return theirs.filter((_, at) => !shared[at])
}

const isOn = (computer: Computer) => (opening: VaultOpening) =>
  opening.computer.userId === computer.userId && opening.computer.deviceId === computer.deviceId

/**
 * Before the Agent reads a message. Someone else's item still open on the computer the Agent runs
 * on stops the turn; on another computer, `reachableComputers` keeps the turn off it.
 */
export async function beforeVaultTurn(
  turn: Turn & { locale?: string | null },
  agentOn: Computer | undefined,
  host = openingHost,
  pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<void> {
  const record = openingsOnRecord()

  if (!record) return
  for (let tried = 1; ; tried++) {
    const rows = await record
      .find({
        $or: [
          { sessionId: turn.sessionId },
          ...(agentOn
            ? [
                {
                  teamId: turn.teamId,
                  'computer.deviceId': agentOn.deviceId,
                  closing: true as const,
                },
              ]
            : []),
        ],
      })
      .toArray()

    if (rows.length === 0) return
    const left = await othersLeft(turn, rows, await turnAsked(turn), host)

    if (!agentOn || !left.some(isOn(agentOn))) return
    if (tried === TRIES)
      throw new AppError(
        409,
        STILL_OPEN,
        localizedErrorMessage(
          STILL_OPEN,
          ERROR_COPY[STILL_OPEN]!.en,
          normalizeLanguage(turn.locale) ?? 'en',
        ),
      )
    await pause(TRY_EVERY_MS)
  }
}

/** Without the computers where an item opened for someone else may still be. */
export async function reachableComputers<T extends { deviceId: string; ownerUserId?: string }>(
  turn: Turn,
  computers: T[],
  host = openingHost,
): Promise<T[]> {
  const record = openingsOnRecord()

  if (computers.length === 0 || !record) return computers
  const rows = await record
    .find({
      teamId: turn.teamId,
      'computer.deviceId': { $in: computers.map(({ deviceId }) => deviceId) },
      $or: [{ sessionId: turn.sessionId }, { closing: true }],
    })
    .toArray()

  if (rows.length === 0) return computers
  const left = await othersLeft(turn, rows, await turnAsked(turn), host)

  return computers.filter(
    ({ deviceId, ownerUserId }) =>
      !left.some(isOn({ deviceId, userId: ownerUserId ?? turn.userId })),
  )
}

/** Before a message joins the running turn: what was opened without its writer goes first. */
export async function beforeVaultSteer(
  conversation: { sessionId: string; userId: string },
  metadata: MessageMetadata,
  host = openingHost,
): Promise<void> {
  const record = openingsOnRecord()

  if (!record) return
  const { sessionId, userId } = conversation
  const { sender, unattested } = metadata
  const rows = await record.find({ sessionId }).toArray()

  if (rows.length === 0) return
  const now = await turnAsked({ sessionId, userId })
  const byOwner =
    !writtenByAgent(metadata) && (sender.type !== 'user' || (sender.id === userId && !unattested))
  const stays = await Promise.all(
    rows.map(
      async (opening) =>
        !opening.closing &&
        ((opening.alone && now.alone && byOwner) ||
          (await sharedWithAll(opening, sessionId, metadata).catch(() => false))),
    ),
  )
  const left = await closeVaultOpenings(
    rows.filter((_, at) => !stays[at]),
    host,
  )

  if (left.length > 0)
    throw new AppError(
      409,
      'runtime_steering_unavailable',
      'This message runs after the current turn',
    )
}
