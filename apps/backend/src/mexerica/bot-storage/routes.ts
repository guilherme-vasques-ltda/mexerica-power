// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Per-bot storage (MEP-180), announced on /agent/mexerica-storage/capabilities; an old server answers
// 404. A bot's private space is its owner's alone: nobody else, a team admin included, opens it.
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'

import { registerBotDeletionRoutes } from '../bot-deletion/routes'
import { registerPublicLinks } from '../drive/public-links'
import { registerGuestReview } from '../drive/review-page'
import { approvalsOn } from '../drive/approved-source'
import { registerPublicPages } from '../drive/public-page'
import { registerDrive } from '../drive/routes'
import { sourceWatchesOn } from '../drive/source-watch/routes'
import { registerPrototypeRoutes } from '../prototypes/routes'

import { botAccess, groupAccess, teamAccess } from './access'
import { registerBackupRoutes } from './backup-routes'
import { registerConnectionRoutes } from './connection-routes'
import { storageContext } from './context'
import { confirmDeletion, dismissDeletion, openDeletions } from './deletions'
import { failed, json, parsed, personOnly, unavailable } from './http'
import { registerMoveRoutes } from './move-routes'
import { createBotStorageObjectRoutes as objectRoutes } from './objects'
import { userUsage } from './quota'
import { registerSpaceRoutes } from './space-routes'
import { startBotStorageSweep } from './sweeper'
import { removeWhatsappMedia } from './whatsapp-media'

import type { BotStorageRouteDeps } from './space-routes'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'
import type { AuthVariables } from '@/middleware/auth'

export type { BotStorageRouteDeps } from './space-routes'

/** What this server supports, each key present only when on: an old app reads none of them. */
export function botStorageCapabilities(
  settings: Pick<MexericaBotStorageSettings, 'enabled'> & {
    shared?: boolean
    s3?: boolean
    managed?: MexericaBotStorageSettings['managed']
    device?: boolean
    botDeletion?: boolean
    publicLinks?: boolean
    reviews?: boolean
    wikiSuggestions?: boolean
    approvedCopies?: boolean
    pages?: boolean
    sourceWatches?: boolean
  },
) {
  if (!settings.enabled) return {}

  return {
    botStorage: true,
    // Documents live only in their payer's own bucket or computer (MEP-427), with the errors
    // `drive_host_offline`, `drive_host_outdated`, `drive_choose_host` and `drive_no_place`;
    // `driveMove`: the payer moves a document to their place and confirms dropping old copies.
    ...(settings.shared
      ? {
          botStorageShared: true,
          botStorageDocuments: true,
          driveOwnPlace: true,
          driveMove: true,
          // Folders are made, renamed and deleted on their own (MEP-1805).
          driveFolders: true,
          // The server copies a file, beside the original or into another folder of its space.
          driveCopy: true,
          // Creating a personal document again with the same `copyKey` returns the first one.
          driveCopyKey: true,
          ...(settings.sourceWatches ? { driveSourceWatches: true } : {}),
          ...(settings.wikiSuggestions ? { driveWikiSuggestions: true } : {}),
          ...(settings.approvedCopies ? { driveApprovedCopies: true } : {}),
          ...(settings.publicLinks && settings.reviews ? { driveReviews: true } : {}),
          ...(settings.publicLinks
            ? { drivePublicLinks: true, drivePublicLinkInventory: true }
            : {}),
        }
      : {}),
    ...(settings.s3 ? { botStorageS3: true, botStorageMove: true } : {}),
    botStorageQuota: true,
    // A copy of a bot and an export of its conversations, into its own space.
    botStorageBackup: true,
    // Only a server whose operator set up their own bucket offers the free space in it; a server
    // run by anyone else never gets those keys, so the apps never show the option there.
    ...(settings.managed ? { botStorageManaged: true } : {}),
    ...(settings.device ? { botStorageDevice: true } : {}),
    ...(settings.botDeletion ? { botDeletion: true } : {}),
    // The person may publish the pages their Bots make (MEP-2205).
    // `botPagesAssemble`: the server builds the file, so an app that cannot may publish too.
    ...(settings.pages ? { botPages: true, botPagesAssemble: true } : {}),
  }
}

const removeMediaBody = z
  .object({ fileIds: z.array(z.string().min(1).max(64)).min(1).max(200) })
  .strict()

const liveDeps: BotStorageRouteDeps = {
  settings: () => config.mexericaBotStorage,
  context: storageContext,
}

/** The signed-in routes, mounted under /agent. */
export function createBotStorageRoutes(deps: Partial<BotStorageRouteDeps> = {}) {
  const { settings, context, connections } = { ...liveDeps, ...deps }
  const app = new Hono<{ Variables: AuthVariables }>()
  const ready = () => {
    const current = settings()

    if (!current.enabled) unavailable()

    return context(current)
  }
  const requireShared = () => {
    const current = settings()

    if (!current.enabled || !current.shared) unavailable()
  }
  const shared = () => {
    requireShared()

    return ready()
  }

  app.get('/mexerica-storage/capabilities', (c) =>
    c.json(
      botStorageCapabilities({
        sourceWatches: sourceWatchesOn(),
        ...settings(),
        approvedCopies: approvalsOn(),
        pages: config.mexericaPages !== null,
      }),
    ),
  )

  app.get('/mexerica-storage/usage', async (c) => {
    const ctx = ready()
    const userId = c.get('userId')

    return c.json(await userUsage(userId, (await ctx.limit?.(userId)) ?? null))
  })

  registerSpaceRoutes(app, '/bots/:sessionId', botAccess, ready)
  registerSpaceRoutes(app, '/channels/:sessionId', groupAccess, shared)
  registerSpaceRoutes(app, '/teams/:teamId', teamAccess, shared)
  const linksOn = () => {
    requireShared()
    if (!settings().publicLinks) unavailable()
  }

  registerPublicLinks(app, '/channels/:sessionId', groupAccess, linksOn)
  registerPublicLinks(app, '/teams/:teamId', teamAccess, linksOn)
  registerDrive(
    app,
    shared,
    requireShared,
    linksOn,
    () => {
      linksOn()
      if (!settings().reviews) unavailable()
    },
    () => {
      if (!settings().wikiSuggestions) unavailable()
    },
  )
  registerPrototypeRoutes(app, ready, () => settings().pageComments !== false)
  registerBackupRoutes(app, ready)
  registerBotDeletionRoutes(app, () => {
    if (!settings().botDeletion) unavailable()

    return ready()
  })
  registerConnectionRoutes(
    app,
    () => {
      const current = settings()

      if (!current.s3) unavailable()

      return current
    },
    connections,
  )
  registerMoveRoutes(app, () => {
    const current = settings()

    if (!current.enabled || !current.s3) unavailable()

    return current
  })

  // The owner deletes their bot's saved WhatsApp media for good, from where the bytes are.
  app.post('/bots/:sessionId/whatsapp/media/remove', async (c) => {
    personOnly(c)
    const ctx = ready()
    const { space } = await botAccess(c)
    const { fileIds } = parsed(removeMediaBody, await json(c))

    return c.json(await removeWhatsappMedia(ctx, space, fileIds).catch(failed))
  })

  app.get('/bots/:sessionId/mexerica-storage/deletions', async (c) => {
    ready()
    const { space } = await botAccess(c)

    return c.json({ deletions: await openDeletions(space) })
  })

  app.post('/bots/:sessionId/mexerica-storage/deletions/:requestId/confirm', async (c) => {
    personOnly(c)
    const ctx = ready()
    const { space } = await botAccess(c)

    return c.json(await confirmDeletion(ctx, space, c.req.param('requestId')).catch(failed))
  })

  app.post('/bots/:sessionId/mexerica-storage/deletions/:requestId/dismiss', async (c) => {
    ready()
    const { space } = await botAccess(c)

    await dismissDeletion(space, c.req.param('requestId')).catch(failed)

    return c.json({ ok: true })
  })

  return app
}

export function createBotStorageObjectRoutes(deps: Partial<BotStorageRouteDeps> = {}) {
  const all = { ...liveDeps, ...deps }
  const app = objectRoutes(all)

  registerGuestReview(app, () => {
    const current = all.settings()

    return current.enabled && current.shared && current.publicLinks && current.reviews
      ? all.context(current)
      : null
  })
  registerPublicPages(app, () => {
    const current = all.settings()

    return current.enabled && current.shared && current.publicLinks ? all.context(current) : null
  })

  return app
}

startBotStorageSweep()
