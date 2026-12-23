// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The connection rule that sends without the card, and what it already sent (MEP-1421).
import { createHash, randomUUID } from 'node:crypto'

import { getConversationBySessionId } from '@/lib/agent/db'

import { day, missing } from './contract'
import { pluginConnections, pluginReads } from './store'

import type { AutoRule } from './auto-policy'
import type { Scope } from './contract'

const owner = ({ teamId, userId }: Scope) => ({ teamId, userId })
/** Each send is one step, kept on the connection for the sliding window of 24 hours. */
const sentField = (botId: string) => `autoSent.${botId}`
const currentRule = (botId: string, max: number) => ({
  [`connection.grants.${botId}`]: 'approve',
  [`connection.auto.${botId}.maxPerDay`]: max,
})
const recent = (
  botId: string,
  since: number,
  input: unknown = { $ifNull: [`$${sentField(botId)}`, []] },
) => ({ $filter: { input, cond: { $gt: ['$$this', since] } } })

/**
 * Same collection and lifetime as the plugin reads; its own id, so the read rules are untouched.
 * Per team and turn: whoever in the conversation ran the tool, the turn's plans keep the card.
 */
const untrustedId = ({ teamId }: Pick<Scope, 'teamId'>, turnKey: string, mark = 'untrusted') =>
  createHash('sha256')
    .update(JSON.stringify([teamId, mark, turnKey]))
    .digest('hex')
/** Narrower than `untrusted`: set only by a tool that brings text from others (act-alone/outside.ts). */
const OUTSIDE = 'outside'

export const autoStore = {
  /** Only while the Bot may still send after confirmation; `null` turns the rule off. */
  async setRule(scope: Scope, id: string, botId: string, rule: AutoRule | null) {
    const field = `connection.auto.${botId}`
    const result = await pluginConnections().updateOne(
      rule
        ? { ...owner(scope), _id: id, [`connection.grants.${botId}`]: 'approve' }
        : { ...owner(scope), _id: id },
      {
        $set: { autoRevision: randomUUID(), ...(rule ? { [field]: rule } : {}) },
        ...(rule ? {} : { $unset: { [field]: '' } }),
      },
    )

    if (!result.matchedCount) throw missing()
  },
  /** Steps the rule sent to this connection for this Bot in the last 24 hours. */
  async sentSince(scope: Scope, botId: string, connectionId: string, now = Date.now()) {
    const row = await pluginConnections().findOne(
      { ...owner(scope), _id: connectionId },
      { projection: { [sentField(botId)]: 1 } },
    )
    const sent = (row as { autoSent?: Record<string, number[]> } | null)?.autoSent?.[botId] ?? []

    return sent.filter((at) => at > now - day).length
  },
  /**
   * Takes `count` sends of the window in one write, only while they fit under `max`: two plans
   * proposed at once never both pass the limit.
   */
  async reserve(
    scope: Scope,
    botId: string,
    connectionId: string,
    count: number,
    max: number,
    now = Date.now(),
  ) {
    const since = now - day
    const result = await pluginConnections().updateOne(
      {
        ...owner(scope),
        _id: connectionId,
        ...currentRule(botId, max),
        $expr: { $lte: [{ $size: recent(botId, since) }, max - count] },
      },
      [
        {
          $set: {
            [sentField(botId)]: {
              $concatArrays: [recent(botId, since), Array.from({ length: count }, () => now)],
            },
          },
        },
      ],
    )

    return result.modifiedCount === 1
  },
  /**
   * When a step leaves, the send taken at approval moves to that moment: the 24 hours count from
   * the real send. Without that send on record, it takes a new one under `max` or does not go.
   */
  async stamp(
    scope: Scope,
    botId: string,
    connectionId: string,
    from: number,
    max: number,
    now = Date.now(),
  ) {
    const moved = await pluginConnections().updateOne(
      { ...owner(scope), _id: connectionId, ...currentRule(botId, max), [sentField(botId)]: from },
      [
        {
          $set: {
            [sentField(botId)]: {
              $concatArrays: [recent(botId, now - day, dropOne(botId, from)), [now]],
            },
          },
        },
      ],
    )

    return moved.modifiedCount === 1 || this.reserve(scope, botId, connectionId, 1, max, now)
  },
  /** Gives back sends taken for a plan that did not go. */
  async release(scope: Scope, botId: string, connectionId: string, count: number, at: number) {
    for (let i = 0; i < count; i++)
      await pluginConnections().updateOne(
        { ...owner(scope), _id: connectionId, [sentField(botId)]: at },
        [{ $set: { [sentField(botId)]: dropOne(botId, at) } }],
      )
  },
  /** The service refused this connection's key; cleared when the key is replaced. */
  async markRefused(scope: Scope, connectionId: string) {
    await pluginConnections().updateOne(
      { ...owner(scope), _id: connectionId },
      { $set: { refused: true } },
    )
  },
  async refused(scope: Scope, connectionId: string) {
    const row = await pluginConnections().findOne(
      { ...owner(scope), _id: connectionId },
      { projection: { refused: 1 } },
    )

    return Boolean((row as { refused?: boolean } | null)?.refused)
  },
  /** The turn read text written by someone else: nothing it proposes goes without the card. */
  async markUntrusted(scope: Scope, turnKey: string, mark?: string) {
    const at = new Date()

    await pluginReads().updateOne(
      { _id: untrustedId(scope, turnKey, mark) },
      { $set: { ...owner(scope), at, expiresAt: new Date(at.getTime() + day) } },
      { upsert: true },
    )
  },
  /** The same, for the conversation's current turn: a native or MCP call ran in it. */
  async markConversation(sessionId: string) {
    const doc = await getConversationBySessionId(sessionId)
    const turnKey = doc?.claudeCodePreviewContext?.activeTurnKey

    if (doc && turnKey)
      await autoStore.markUntrusted({ teamId: doc.teamId ?? '', userId: doc.userId }, turnKey)
  },
  async untrustedInTurn(scope: Pick<Scope, 'teamId'>, turnKey: string, mark?: string) {
    return Boolean(
      await pluginReads().findOne(
        { _id: untrustedId(scope, turnKey, mark), teamId: scope.teamId },
        { projection: { _id: 1 } },
      ),
    )
  },
  markOutside: (scope: Scope, turnKey: string) => autoStore.markUntrusted(scope, turnKey, OUTSIDE),
  outsideInTurn: (teamId: string, turnKey: string) =>
    autoStore.untrustedInTurn({ teamId }, turnKey, OUTSIDE),
}
export type AutoStore = typeof autoStore

const dropOne = (botId: string, at: number) => {
  const list = { $ifNull: [`$${sentField(botId)}`, []] }
  const index = { $indexOfArray: [list, at] }

  return {
    $cond: [
      { $lt: [index, 0] },
      list,
      {
        $concatArrays: [
          { $slice: [list, index] },
          { $slice: [list, { $add: [index, 1] }, { $size: list }] },
        ],
      },
    ],
  }
}
