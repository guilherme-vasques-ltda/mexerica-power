import { z } from 'zod'

import { ARTIFACT_MAX_CHARS } from '@/lib/agent/tools-skilled/artifact-tool'
import { AppError } from '@/lib/errors'

import { botAccess, ownedBot, teamOf } from '../bot-storage/access'
import { failed, json, parsed, personOnly } from '../bot-storage/http'
import { objectUrl, signStorageTicket } from '../bot-storage/ticket'

import { handPrototype } from './hand'
import { openFiles, savePrototype } from './save'
import { prototypes } from './store'

import type { AuthedEnv } from '../bot-storage/access'
import type { BotStorageContext } from '../bot-storage/files'
import type { Context, Hono } from 'hono'

const artifactId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/u)
const saveBody = z
  .object({
    artifactId,
    title: z.string().trim().min(1).max(120),
    content: z.string().min(1).max(ARTIFACT_MAX_CHARS),
  })
  .strict()

/** The interactive pages a Bot made, for its owner alone, like the rest of the Bot's Drive. */
export function registerPrototypeRoutes(
  app: Hono<AuthedEnv>,
  ready: () => BotStorageContext,
  comments: () => boolean,
) {
  const path = '/bots/:sessionId/mexerica-storage/prototypes'

  /** The page's versions whose files can still be opened. */
  const versionsFor = async (c: Context<AuthedEnv>, exactTeamId?: string) => {
    ready()
    const { space, archived } = await botAccess(c)

    if (exactTeamId && space.teamId !== exactTeamId) return []
    const line = await prototypes().findOne({
      teamId: space.teamId,
      botId: space.ref,
      artifactId: parsed(artifactId, c.req.param('id')),
    })
    const versions = line?.versions ?? []
    const open = await openFiles(versions)

    c.header('Cache-Control', 'private, no-store')

    const canComment = !archived && comments()

    return versions
      .filter((version) => open.has(version.fileId))
      .map((version) => ({ ...version, canComment }))
  }

  app.get(`${path}/:id`, async (c) =>
    c.json({
      versions: (await versionsFor(c)).map((version) => ({
        ...version,
        createdAt: version.createdAt.toISOString(),
      })),
    }),
  )

  // A link for minutes that shows one version in a browser, on an origin of its own.
  app.get(`${path}/:id/versions/:version/link`, async (c) => {
    personOnly(c)
    const fileId = c.req.query('fileId')
    const teamId = fileId === undefined ? undefined : await teamOf(c)

    if (fileId !== undefined && !teamId) throw new AppError(404, 'not_found', 'File not found')
    const version = (await versionsFor(c, teamId)).find(
      (v) =>
        String(v.version) === c.req.param('version') &&
        (fileId === undefined || fileId === v.fileId),
    )

    if (!version) throw new AppError(404, 'not_found', 'File not found')
    const { ticket, expiresAt } = signStorageTicket(version.fileId, 'view')

    return c.json({ url: objectUrl(ticket), expiresAt: expiresAt.toISOString() })
  })

  // The card's "Try again", after a save the Bot's own turn could not make.
  app.post(path, async (c) => {
    personOnly(c)
    const ctx = ready()
    const { space, userId } = await botAccess(c)
    const saved = await savePrototype(
      ctx,
      { teamId: space.teamId, sessionId: space.ref, userId },
      parsed(saveBody, await json(c)),
    ).catch(failed)

    return c.json({ ...saved, createdAt: saved.createdAt.toISOString() }, 201)
  })

  // Goes on with a page in another Bot once the one that made it is archived.
  app.post(`${path}/:id/hand`, async (c) => {
    personOnly(c)
    const ctx = ready()
    const { botId } = parsed(
      z.object({ botId: z.string().min(1).max(128) }).strict(),
      await json(c),
    )
    const [from, to] = await Promise.all([
      ownedBot(c, c.req.param('sessionId')),
      ownedBot(c, botId),
    ])

    if (!from || !to || from.teamId !== to.teamId)
      throw new AppError(404, 'not_found', 'Bot not found')
    if (!from.archived || to.archived)
      throw new AppError(409, 'conflict', 'Only a page of an archived Bot goes to an active one')
    const bot = ({ teamId, botId: sessionId, userId }: typeof from) => ({
      teamId,
      sessionId,
      userId,
    })

    return c.json(
      await handPrototype(ctx, bot(from), bot(to), parsed(artifactId, c.req.param('id'))).catch(
        failed,
      ),
    )
  })
}
