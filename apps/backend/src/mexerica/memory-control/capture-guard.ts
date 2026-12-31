import { config } from '@/config'
import { generalAccessOf } from '@/lib/agent/db/access'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'

import { availableTo } from '@/lib/agent/memory-native/store/availability'
import { agentMemories, LIVE_RECORD_FILTER } from '@/lib/agent/memory-native/store/shared'

import { turnGrant } from '../notebooks/turn'
import { projectBotAbove } from '../projects/bot-marker'
import { asksFirst } from '../act-alone/store'
import { hiddenAreasOf } from '../area-preferences/store'
import { BERGA_NAME, isBerga } from '../berga/marker'
import { areaOn } from '../personal-areas-tools/gate'

import { ownerText, personalMemoryText, personalMessageDraft } from './personal-message'
import { preferenceKey } from './review-policy'
import { allows, digest, lockedPreferences, settings } from './settings'

import type { Capture } from './capture-rule'
import type { Owner, Preferences } from './settings'
import type { ClientSession } from 'mongodb'

export type Source = Owner & {
  sessionId: string
  messageId: string
  turnKey: string
  bot?: boolean
}
export { AUTO_TAG } from './capture-rule'

/** The live grant and the author's actual text must still be present on retry. */
export async function captureSource(source: Source, prefs: Preferences, session?: ClientSession) {
  if (prefs.captureEnabled !== true) return
  const { userId, teamId, sessionId, turnKey, messageId } = source
  const task = await agentConversations().findOne({ userId, teamId, sessionId }, { session })
  const turn = task?.claudeCodePreviewContext

  if (!task || turn?.activeTurnKey !== turnKey || turn.unsignedText) return
  if (source.bot) {
    const stamp = turn.notebookSource

    if (
      !stamp?.channelId ||
      !stamp.singlePost ||
      stamp.messageId !== messageId ||
      !allows(prefs, stamp.channelId) ||
      !allows(prefs, sessionId) ||
      task.mexericaProjectId ||
      task.reservedMemberId ||
      task.reservedFromBots ||
      task.botTopicOf !== undefined ||
      task.participantIds?.length ||
      task.agentSessionIds?.length ||
      projectBotAbove(task) ||
      task.parentSessionId ||
      task.delegation ||
      generalAccessOf(task) !== 'none' ||
      config.agent.memoryProvider !== 'native' ||
      (task.memoryProvider && task.memoryProvider !== 'native')
    )
      return
    const grant = await turnGrant({
      userId,
      teamId,
      sessionId,
      turnKey,
      turnOrigin: 'trigger',
      locale: 'pt-BR',
    })
    const channel = grant?.source?.sessionId

    if (
      !grant?.owner ||
      !grant.canWrite ||
      grant.scope !== 'bot' ||
      channel !== stamp.channelId ||
      grant.source?.messageId !== messageId ||
      !grant.conversationObjectId?.equals(task._id)
    )
      return
    const room = await agentConversations().findOne(
      { userId, teamId, sessionId: channel },
      { session },
    )

    if (
      !room ||
      room.participantIds?.length ||
      room.agentSessionIds?.length !== 1 ||
      room.agentSessionIds[0] !== sessionId ||
      room.reservedFromBots ||
      room.reservedMemberId ||
      room.mexericaProjectId ||
      room.parentSessionId ||
      room.botTopicOf ||
      room.delegation
    )
      return
    const post = await agentMessages().findOne(
      { userId, sessionId: channel, messageId, signedInPostId: messageId },
      { session },
    )
    const text = post && ownerText(post, userId)

    if (
      !post?._id ||
      !text ||
      !task.title?.trim() ||
      /[\p{C}\p{Zl}\p{Zp}<>\x60]/u.test(task.title) ||
      !(await personalMemoryText(text))
    )
      return

    return {
      text,
      name: task.title.trim().slice(0, 80),
      botId: sessionId,
      fingerprint: digest(
        teamId,
        sessionId,
        channel,
        messageId,
        post._id,
        text,
        task.title,
        grant.target,
      ),
    }
  }

  if (
    turn.ownerRequestId !== messageId ||
    !turn.activeTurnHuman ||
    turn.activeTurnOrigin !== 'user'
  )
    return
  const draft = await personalMessageDraft(source, session, prefs, true)

  if (!draft) return
  const berga = isBerga(task)

  return { ...draft, name: berga ? BERGA_NAME : 'Mexerica', botId: berga ? 'berga' : undefined }
}

export async function areaAllowed(owner: Owner & { server: string }, area: 'people' | 'notes') {
  if (!areaOn(owner, area)) return false
  const hidden = await hiddenAreasOf(owner.userId)

  return (
    !hidden.includes(area) &&
    !hidden.includes('autosave') &&
    !(await asksFirst(owner, area === 'notes' ? 'note' : 'person'))
  )
}

/** Runs in the destination's transaction. A failed claim rolls back the
 * destination too. Only digests survive a deletion, so replay cannot undo it. */
export function captureGuard(
  source: Source,
  fingerprint: string,
  item: Capture,
  revision: number,
  server: string,
) {
  const { userId, teamId, sessionId } = source
  const owner = { userId, teamId }
  const key = digest(
    userId,
    teamId,
    source.bot ? sessionId : '',
    item.area,
    item.area === 'people' ? item.contact : '',
    item.text.toLowerCase().replace(/\.$/u, ''),
  )

  return async (session: ClientSession) => {
    const prefs = await lockedPreferences(owner, sessionId, session)

    if (
      !prefs ||
      prefs.revision !== revision ||
      (await captureSource(source, prefs, session))?.fingerprint !== fingerprint ||
      (item.area !== 'memory' && !(await areaAllowed({ ...owner, server }, item.area)))
    )
      return refused()

    // A correction belongs in review rather than a second, conflicting record.
    const topic = item.area === 'memory' && preferenceKey(item.text)

    if (topic) {
      const pool = agentMemories().find(
        {
          teamId,
          ownerUserId: userId,
          scope: 'personal',
          restrictedToSessionId: source.bot ? sessionId : { $exists: false },
          $and: [LIVE_RECORD_FILTER, await availableTo(userId, teamId, sessionId, prefs)],
        },
        { session, projection: { text: 1 }, maxTimeMS: 500 },
      )

      for await (const row of pool) if (preferenceKey(row.text) === topic) return refused()
    }

    const result = await settings().updateOne(
      {
        _id: digest(userId, teamId),
        captureKeys: { $ne: key },
        'captureKeys.10000': { $exists: false },
      },
      { $addToSet: { captureKeys: key } },
      { session },
    )

    if (!result.modifiedCount) refused()
  }
}

function refused(): never {
  throw new Error('Capture unavailable')
}
