import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { botAccess } from '../bot-storage/access'
import { storageContext } from '../bot-storage/context'
import { failed, json, parsed, personOnly, unavailable } from '../bot-storage/http'

import { assembleVersion, confirmedVersion } from './assemble'
import { cdnFiles } from './cdn-files'
import { changePage } from './change'
import { deletePage } from './delete'
import { callPages } from './gateway'
import { openerUrl } from './opener'
import {
  checkOutcome,
  listOutcomes,
  previewOutcomeInput,
  recordOutcomeInput,
  saveOutcome,
  startOutcome,
  startOutcomeInput,
} from './outcomes/store'
import { prototypeOf, publicationOf, publicationsOf, publish } from './publish'

import type { FetchAsset } from '../../../../../packages/page-export/src/assemble.ts'
import type { AuthedEnv } from '../bot-storage/access'
import type { BotStorageContext } from '../bot-storage/files'
import type { MexericaPagesSettings } from '@/config/mexerica-pages'
import type { Context } from 'hono'

const pageId = z.uuid()
const version = z.number().int().positive()
const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/u)
const artifactId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/u)
/** What the pages service takes, in characters; escaped as JSON each may weigh six bytes. */
const MAX_HTML = 2_000_000
const publication = z
  .object({
    version,
    // Absent when the app cannot build the file itself (the phones): the server builds it.
    html: z.string().min(1).max(MAX_HTML).optional(),
    /** What the check said may not work online, as the person confirmed it. */
    missing: z.array(z.string()).optional(),
    requestId: z.uuid(),
    replaces: z.object({ id: pageId, version }).strict().optional(),
  })
  .strict()
const change = z.union([
  z.object({ version, title: z.string().trim().min(1).max(120) }).strict(),
  z.object({ version, visibility: z.enum(['private', 'link']) }).strict(),
  z.object({ version, renew: z.number().int().positive().max(999_999_999_999) }).strict(),
])

type AssembleDeps = { storage: () => BotStorageContext; files: () => FetchAsset }

const liveStorage = () =>
  config.mexericaBotStorage.enabled ? storageContext(config.mexericaBotStorage) : unavailable()

/**
 * The pages a person published, for that person alone, signed in to the app: an agent's token is
 * refused, since what is on the web changes only with the person's confirmation. The owner is
 * always who signed in, never something the app sends.
 */
export function createPagesRoutes(
  settings: () => MexericaPagesSettings = () => config.mexericaPages,
  { storage = liveStorage, files = () => cdnFiles() }: Partial<AssembleDeps> = {},
) {
  const app = new Hono<AuthedEnv>()
  const ready = (c: Context<AuthedEnv>) => {
    const current = settings()

    if (!current) return unavailable()
    personOnly(c)
    c.header('Cache-Control', 'private, no-store')

    return { current, owner: c.get('userId') }
  }

  app.get('/mexerica-pages', async (c) => {
    const { current, owner } = ready(c)

    return c.json({
      ...(await publicationsOf(current, owner)),
      ...(config.mexericaPageOutcomes ? { pageOutcomes: true } : {}),
    })
  })

  app.get('/mexerica-pages/outcomes', async (c) => {
    const { owner } = ready(c)

    if (!config.mexericaPageOutcomes) return unavailable()

    return c.json({ outcomes: await listOutcomes(owner) })
  })

  app.post('/mexerica-pages/outcomes', bodyLimit({ maxSize: 4096 }), async (c) => {
    const { current, owner } = ready(c)

    if (!config.mexericaPageOutcomes) return unavailable()

    return c.json(await startOutcome(current, owner, parsed(startOutcomeInput, await json(c))), 201)
  })

  app.post('/mexerica-pages/outcomes/:id', bodyLimit({ maxSize: 4096 }), async (c) => {
    const { current, owner } = ready(c)

    if (!config.mexericaPageOutcomes) return unavailable()
    const id = parsed(z.string().regex(/^[a-f0-9]{64}$/u), c.req.param('id'))
    const input = parsed(z.union([recordOutcomeInput, previewOutcomeInput]), await json(c))

    return 'preview' in input
      ? c.json(await checkOutcome(current, owner, id, input))
      : c.json(await saveOutcome(current, owner, id, input))
  })

  // A link that opens the private page once, within a minute.
  app.post('/mexerica-pages/:id/open', async (c) => {
    const { current, owner } = ready(c)
    const id = parsed(pageId, c.req.param('id'))
    const page = parsed(z.object({ slug }).strict(), await json(c))

    return c.json({ url: openerUrl(page.slug, await callPages(current, 'open', owner, { id })) })
  })

  const ofPrototype = '/mexerica-pages/bots/:sessionId/prototypes/:id'
  const lineFor = async (c: Context<AuthedEnv>) =>
    prototypeOf((await botAccess(c)).space, parsed(artifactId, c.req.param('id')))

  app.get(ofPrototype, async (c) => {
    const { current, owner } = ready(c)

    return c.json(await publicationOf(current, owner, await lineFor(c)))
  })

  app.post(ofPrototype, bodyLimit({ maxSize: 6 * MAX_HTML + 4096 }), async (c) => {
    const { current, owner } = ready(c)
    const line = await lineFor(c)
    const { missing, ...body } = parsed(publication, await json(c))
    const html =
      body.html ??
      (await confirmedVersion(storage(), line, { ...body, missing }, files()).catch(failed))

    return c.json(await publish(current, owner, line, { ...body, html }), 201)
  })

  // Read before the person confirms: what may not work online, and whether it fits.
  app.get(`${ofPrototype}/versions/:version/check`, async (c) => {
    ready(c)
    const line = await lineFor(c)
    const at = parsed(z.coerce.number().pipe(version), c.req.param('version'))
    const file = await assembleVersion(storage(), line, at, files()).catch(failed)

    return c.json({ missing: file?.missing ?? [], tooLarge: file === null })
  })

  app.patch('/mexerica-pages/:id', async (c) => {
    const { current, owner } = ready(c)
    const id = parsed(pageId, c.req.param('id'))
    const body = parsed(change, await json(c))
    const what =
      'title' in body
        ? ({ action: 'title', value: body.title } as const)
        : 'visibility' in body
          ? ({ action: 'visibility', value: body.visibility } as const)
          : ({ action: 'renew', value: String(body.renew) } as const)

    return c.json(await changePage(current, owner, { id, version: body.version, ...what }))
  })

  app.delete('/mexerica-pages/:id', async (c) => {
    const { current, owner } = ready(c)
    const id = parsed(pageId, c.req.param('id'))
    const at = parsed(z.coerce.number().pipe(version), c.req.query('version'))

    if (c.req.query('purge') !== '1')
      throw new AppError(
        409,
        'pages_purge_confirmation',
        'Update the app to confirm permanent deletion',
      )

    return c.json(await deletePage(current, owner, id, at, storage).catch(failed))
  })

  return app
}
