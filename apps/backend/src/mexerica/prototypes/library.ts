import { z } from 'zod'

import { agentConversations } from '@/lib/agent/db'
import {
  ACCESS_PROJECTION,
  conversationAccess,
  readableConversationScope,
} from '@/lib/agent/db/access'
import { AppError } from '@/lib/errors'
import { opensAsBot } from '@/mexerica/berga/guard'
import { callerMayReach } from '@/mexerica/reserved-bots/caller'

import { teamOf } from '../bot-storage/access'
import { parsed, personOnly } from '../bot-storage/http'

import { openFiles } from './save'
import { ensurePrototypeIndexes, prototypes } from './store'

import type { AuthedEnv } from '../bot-storage/access'
import type { Hono } from 'hono'

const PAGE_SIZE = 40
const FILE_BATCH = 400
const cursor = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z:[\w-]{1,128}$/u)

/** The person's saved Drive pages in the current team, independent of web publishing. */
export function registerPrototypeLibrary(
  app: Hono<AuthedEnv>,
  requireLibrary: () => void,
  comments: () => boolean,
) {
  app.get('/mexerica-storage/prototypes', async (c) => {
    personOnly(c)
    requireLibrary()
    const teamId = await teamOf(c)

    if (!teamId) throw new AppError(404, 'not_found', 'Team not found')
    c.header('Cache-Control', 'private, no-store')
    const userId = c.get('userId')
    const after = parsed(cursor.optional(), c.req.query('after'))
    const before = after && { updatedAt: new Date(after.slice(0, 24)), _id: after.slice(25) }

    if (before && !Number.isFinite(before.updatedAt.getTime()))
      throw new AppError(400, 'invalid_request', 'Invalid page cursor')
    await ensurePrototypeIndexes()
    const lines = await prototypes()
      .find(
        {
          teamId,
          userId,
          erasingAccountSpaces: { $exists: false },
          deletingPage: { $exists: false },
          ...(before && {
            $or: [
              { updatedAt: { $lt: before.updatedAt } },
              { updatedAt: before.updatedAt, _id: { $lt: before._id } },
            ],
          }),
        },
        { projection: { botId: 1, artifactId: 1, versions: 1, updatedAt: 1 } },
      )
      .sort({ updatedAt: -1, _id: -1 })
      .limit(PAGE_SIZE + 1)
      .toArray()
    const last = lines.length > PAGE_SIZE ? lines[PAGE_SIZE - 1] : null

    if (last) lines.pop()
    const sessionId = { $in: [...new Set(lines.map((line) => line.botId))] }
    const bots = await agentConversations()
      .find(
        { ...readableConversationScope({ sessionId }, userId, teamId), userId },
        { projection: { ...ACCESS_PROJECTION, 'metadata.source': 1, archivedAt: 1, title: 1 } },
      )
      .toArray()
    const allowed = new Map(
      (
        await Promise.all(
          bots.map(async (bot) =>
            opensAsBot(c, bot) &&
            conversationAccess(bot, userId) === 'owner' &&
            (await callerMayReach(c, bot.sessionId))
              ? ([bot.sessionId, bot] as const)
              : null,
          ),
        )
      ).filter((entry) => entry !== null),
    )
    const owned = lines.filter((line) => allowed.has(line.botId))
    const versions = owned.flatMap((line) => line.versions)
    const files = new Set<string>()

    for (let offset = 0; offset < versions.length; offset += FILE_BATCH) {
      for (const fileId of await openFiles(versions.slice(offset, offset + FILE_BATCH))) {
        files.add(fileId)
      }
    }
    const canComment = comments()
    const pages = owned.flatMap(({ botId, artifactId, versions }) => {
      const bot = allowed.get(botId)!
      const revision = versions.findLast((version) => files.has(version.fileId))

      if (!revision) return []

      return [
        {
          teamId,
          botId,
          artifactId,
          agentName: bot.title,
          ...revision,
          createdAt: revision.createdAt.toISOString(),
          canComment: canComment && !bot.archivedAt,
        },
      ]
    })

    return c.json({
      pages,
      ...(last && { next: `${last.updatedAt.toISOString()}:${last._id}` }),
    })
  })
}
