import { ObjectId } from 'mongodb'

import { getConversation } from '@/lib/agent/db'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { AppError } from '@/lib/errors'

import { pluginsBrandText } from './brand'
import { memberAtLimit, teamAtLimit, withOwnerAndTeam } from './composio-connection-slots'
import { COMPOSIO_NAME_PREFIX, PERSONAL_ROWS, composioConnections } from './composio-connections'
import { inMembership, normalizeId, pairMembership } from './composio-departure-marks'
import { composioTeamNameSource, leavingAmong } from './composio-team-connections'
import { connectionNames } from './connection-names'
import { catalogConnectionKey } from './connection-policy'
import { closeConnectionPoliciesExcept } from './connection-policy-store'

import type { ComposioConnection } from './composio-connections'
import type { ShareAdapter, Shareable } from './connection-share-adapter'

type OwnBot = (userId: string, teamId: string, botId: string) => Promise<boolean>

const liveBotOf: OwnBot = async (userId, teamId, botId) =>
  isLiveBotOf(await getConversation(botId, userId, teamId), userId, teamId)

const shareableOf = (row: ComposioConnection, ownerId: string): Shareable => {
  const service = `${COMPOSIO_NAME_PREFIX}${row.toolkit}`

  return {
    id: row._id.toHexString(),
    ownerId,
    serviceLabel: pluginsBrandText(row.serviceName),
    identity: row.identity,
    personalScope: `personal:${ownerId}:${service}`,
    teamScope: `team:${row.teamId}:shared:${service}`,
    view: { toolkit: row.toolkit, serviceName: pluginsBrandText(row.serviceName) },
  }
}

const tooMany = () => new AppError(409, 'composio_connection_limit', 'Too many catalog connections')

const rowOf = (teamId: string, id: string) =>
  ObjectId.isValid(id) ? { _id: new ObjectId(id), teamId: normalizeId(teamId) } : null

/** Mexerica Plugins connections in the share requests (MEP-96). `ownBot` is replaceable in tests. */
export function composioShareAdapter(ownBot: OwnBot = liveBotOf): ShareAdapter {
  return {
    kind: 'composio',
    async privateOne(teamId, id, session) {
      const filter = rowOf(teamId, id)
      // A Google row brought over from an older record stays tied to it, so it stays private.
      const row =
        filter &&
        (await composioConnections().findOne(
          { ...filter, ...PERSONAL_ROWS, migratedFrom: { $exists: false } },
          { session },
        ))

      return row?.userId ? shareableOf(row, row.userId) : null
    },
    async sharedOne(teamId, id, session) {
      const filter = rowOf(teamId, id)
      const row =
        filter &&
        (await composioConnections().findOne(
          { ...filter, space: 'team', sharedAt: { $exists: true }, orphanedAt: { $exists: false } },
          { session },
        ))

      return row?.authorizedBy ? shareableOf(row, row.authorizedBy) : null
    },
    async teamNames(teamId, userId, shareable) {
      const service = shareable.personalScope.slice(shareable.personalScope.lastIndexOf(':') + 1)
      const source = await composioTeamNameSource(service, teamId, userId, 'ADMINISTRATOR')

      if (source) await connectionNames(shareable.teamScope, source.label, source.load)
    },
    locked: (teamId, ownerId, body) => withOwnerAndTeam(ownerId, normalizeId(teamId), body),
    async share(teamId, shareable, actor, session) {
      const team = normalizeId(teamId)

      if (await teamAtLimit(team, session)) throw tooMany()
      const owner = normalizeId(shareable.ownerId)
      const membership = await pairMembership(team, owner, session)
      const own = { _id: new ObjectId(shareable.id), teamId: team, userId: owner, ...PERSONAL_ROWS }
      const row = await composioConnections().findOne(own, {
        session,
        projection: { membership: 1 },
      })

      // Its owner must still be in the team with the entry it was made in, and not leaving: a
      // departure already stopped a row of an earlier entry, and moving it never brings it back.
      if (
        !row ||
        membership.state !== 'active' ||
        !inMembership(row, membership) ||
        (await leavingAmong([owner], session)).size
      ) {
        throw new AppError(404, 'connection_not_found', 'Connection not found')
      }
      // A choice another member's bot got while it was back with its owner, after the take-back
      // closed the others', goes now: only what its owner's bots were given comes along.
      await closeConnectionPoliciesExcept(
        catalogConnectionKey(shareable.id),
        (pair) => ownBot(owner, pair.teamId, pair.botId),
        actor,
        session,
      )
      const now = new Date()

      // Like every team row it names no owner, so a server without team connections never
      // reads it as its owner's own.
      const moved = await composioConnections().updateOne(
        own,
        {
          $set: {
            space: 'team',
            authorizedBy: owner,
            memberAllowList: [owner],
            listedAs: { [owner]: membership.generation },
            membership: membership.generation,
            sharedAt: now,
            updatedAt: now,
          },
          // A screen that read the list before it was shared, or before it went back, is out of date.
          $inc: { listRevision: 1 },
          $unset: { userId: '' },
        },
        { session },
      )

      if (!moved.matchedCount)
        throw new AppError(404, 'connection_not_found', 'Connection not found')
    },
    async unshare(teamId, shareable, actor, session) {
      const team = normalizeId(teamId)
      const owner = normalizeId(shareable.ownerId)

      // Back with its owner it counts as theirs, under the same cap as one they connect now.
      if (await memberAtLimit(team, owner, session)) throw tooMany()
      // Only its owner's bots keep what they were given; every other bot's choice is closed.
      await closeConnectionPoliciesExcept(
        catalogConnectionKey(shareable.id),
        (pair) => ownBot(shareable.ownerId, pair.teamId, pair.botId),
        actor,
        session,
      )
      const back = await composioConnections().updateOne(
        {
          _id: new ObjectId(shareable.id),
          teamId: team,
          space: 'team',
          authorizedBy: owner,
          sharedAt: { $exists: true },
          orphanedAt: { $exists: false },
        },
        {
          $set: { space: 'personal', userId: owner, updatedAt: new Date() },
          $unset: { authorizedBy: '', memberAllowList: '', listedAs: '', sharedAt: '' },
          $inc: { listRevision: 1 },
        },
        { session },
      )

      if (!back.matchedCount)
        throw new AppError(404, 'connection_not_found', 'Connection not found')
    },
  }
}
