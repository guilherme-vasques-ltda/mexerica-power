// What a rewind of the 1:1 chat does to the Bot's own conversation (MEP-1787). The turns taken out may
// sit between turns of a group that stay, so everything keeps its position and none is used twice.
import { agentMessages } from '@/lib/agent/db/shared'

import { applyToConversation } from './apply'
import { turnsOfChatAfter } from './bot-memory'
import { keptMessages, scopeOf, stateAfter, takeOut } from './messages'

import type { ClientSession } from 'mongodb'
import type { Rewindable } from './rules'
import type { AsideState, ConversationRewind } from './store'

export type BotCut = { gone: string[]; fromIndex?: number; out: AsideState }

const lastIndex = async (bot: Rewindable, session: ClientSession) =>
  (
    await agentMessages().findOne(scopeOf(bot), {
      sort: { index: -1 },
      projection: { index: 1 },
      session,
    })
  )?.index ?? -1

/** The summary and checkpoint that restate something at or after `index`. */
const stateFrom = async (bot: Rewindable, index: number, session: ClientSession) =>
  stateAfter(bot, await keptMessages(bot, index - 1, session))

/** Moves the turns this chat had with the Bot after `anchor` out of the Bot's conversation. */
export async function cutBot(
  bot: Rewindable,
  chat: Rewindable,
  anchor: { index: number; createdAt: Date },
  rewindId: string,
  session: ClientSession,
  undoing: boolean,
): Promise<BotCut> {
  const ids = await turnsOfChatAfter(bot, chat, anchor, session, undoing)

  if (ids.length === 0) return { gone: [], out: {} }
  const first = await agentMessages().findOne(
    { ...scopeOf(bot), messageId: { $in: ids } },
    { sort: { index: 1 }, projection: { index: 1 }, session },
  )
  const fromIndex = first?.index ?? 0
  const out = await stateFrom(bot, fromIndex, session)

  // Before anything leaves: a later message, of a group too, must not take the place of one that may return.
  bot.mexericaIndexFloor = Math.max(bot.mexericaIndexFloor ?? -1, await lastIndex(bot, session))
  const gone = await takeOut(bot, { messageId: { $in: ids } }, rewindId, session)

  return { gone, fromIndex, out }
}

/** Records a cut in the Bot's conversation, with what an undone one put back there. */
export async function returnToBot(
  bot: Rewindable,
  cut: BotCut | undefined,
  back: ConversationRewind['bot'],
  session: ClientSession,
) {
  if (!cut?.gone.length && back?.fromIndex === undefined) return
  const returned =
    back?.fromIndex === undefined ? {} : await stateFrom(bot, back.fromIndex, session)
  const { checkpoint, ...summary } = back?.aside ?? {}
  // A checkpoint a group's turn wrote since stays: it is newer than the one set aside.
  const keepsCheckpoint = Boolean(bot.checkpoint) && !cut?.out.checkpoint
  const { checkpoint: _checkpoint, ...stale } = { ...returned, ...cut?.out }

  await applyToConversation(
    bot,
    {
      count: await agentMessages().countDocuments(scopeOf(bot), { session }),
      out: { ...stale, ...(cut?.out.checkpoint ? { checkpoint: cut.out.checkpoint } : {}) },
      back: { ...summary, ...(checkpoint && !keepsCheckpoint ? { checkpoint } : {}) },
      ...(bot.mexericaIndexFloor === undefined
        ? {}
        : { set: { mexericaIndexFloor: bot.mexericaIndexFloor } }),
    },
    session,
  )
}
