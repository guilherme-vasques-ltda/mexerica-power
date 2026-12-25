import { z } from 'zod'

import { ARTIFACT_MAX_CHARS } from '@/lib/agent/tools-skilled/artifact-tool'

import { botAccess } from '../bot-storage/access'
import { failed, json, parsed, personOnly } from '../bot-storage/http'

import { openFiles, savePrototype } from './save'
import { prototypes } from './store'

import type { AuthedEnv } from '../bot-storage/access'
import type { BotStorageContext } from '../bot-storage/files'
import type { Hono } from 'hono'

const artifactId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/u)
const saveBody = z
  .object({
    artifactId,
    title: z.string().trim().min(1).max(120),
    content: z.string().min(1).max(ARTIFACT_MAX_CHARS),
  })
  .strict()

/** The interactive pages a Bot made, for its owner alone, like the rest of the Bot's Drive. */
export function registerPrototypeRoutes(app: Hono<AuthedEnv>, ready: () => BotStorageContext) {
  const path = '/bots/:sessionId/mexerica-storage/prototypes'

  app.get(`${path}/:id`, async (c) => {
    ready()
    const { space } = await botAccess(c)
    const line = await prototypes().findOne({
      teamId: space.teamId,
      botId: space.ref,
      artifactId: parsed(artifactId, c.req.param('id')),
    })
    const versions = line?.versions ?? []
    const open = await openFiles(versions)

    c.header('Cache-Control', 'private, no-store')

    return c.json({
      id: line?._id ?? null,
      versions: versions
        .filter((version) => open.has(version.fileId))
        .map((version) => ({ ...version, createdAt: version.createdAt.toISOString() })),
    })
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
}
