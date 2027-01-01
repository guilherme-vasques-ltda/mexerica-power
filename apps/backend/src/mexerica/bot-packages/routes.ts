// `/agent/mexerica-bot-packages` (MEP-1935): what a Bot's package brought, its starting notes and its
// update. Installing goes through `/agent/bot-imports`. Announced at `capabilities`, so an app only
// offers complete packages where the server can take them.
import { randomUUID } from 'node:crypto'

import { Hono } from 'hono'
import { z } from 'zod'

import { withBotImportAdmission } from '@/lib/agent/bot-import/admission'
import { readBotBundle } from '@/lib/agent/bot-import/archive'
import { BUNDLE_LIMITS } from '@/lib/agent/bot-import/manifest'
import { agentConversations } from '@/lib/agent/db'
import { readBoundedBody } from '@/lib/agent/inbound-files'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { zv } from '@/lib/validate'
import { assertNoSecretInInstructions } from '@/mexerica/instruction-secrets'
import { ownBot } from '@/mexerica/transcription/bot-tools-routes'
import { requireKeyOwner } from '@/mexerica/voice/key-owner'

import { livePackageDeps, readPackage } from './context'
import { updatePackage } from './install'
import { PACKAGE_LIMITS, editedMemories, missingProviders, textHash } from './model'
import { readPackageRoutines } from './routine-checks'
import { packageUpdateSteps } from './update-steps'

import type { PackageContext, PackageDeps } from './context'
import type { InstalledPackage } from './model'

const memoriesBody = z
  .object({
    revision: z.number().int().positive(),
    memories: z
      .array(
        z
          .object({
            id: z.string().max(64).optional(),
            text: z.string().trim().min(1).max(PACKAGE_LIMITS.memoryChars),
          })
          .strict(),
      )
      .max(PACKAGE_LIMITS.memories * 2),
  })
  .strict()

export function packageView(installed: InstalledPackage, ready: ReadonlySet<string> | null) {
  const state = (provider: string) => {
    if (!ready) return 'unknown' as const

    return missingProviders([provider], ready).length ? ('missing' as const) : ('ready' as const)
  }

  return {
    packageId: installed.packageId,
    version: installed.version,
    revision: installed.revision,
    requirements: installed.requirements.map((item) => ({ ...item, state: state(item.provider) })),
    skills: installed.skills.map(({ key, description, needs }) => ({ key, description, needs })),
    commands: installed.commands.map(({ key, description, needs }) => ({
      key,
      description,
      needs,
    })),
    memories: installed.memories.map(({ id, text, shipped }) => ({
      id,
      text,
      edited: shipped === null || textHash(text) !== shipped,
    })),
  }
}

const missing = () => new AppError(404, 'package_not_found', 'This Bot has no package')

export function createBotPackageRoutes(deps: PackageDeps = livePackageDeps) {
  const app = new Hono<{ Variables: { userId: string } }>()
  const base = '/mexerica-bot-packages'

  app.use(`${base}/*`, async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  app.get(`${base}/capabilities`, requireKeyOwner, (c) =>
    c.json({
      botPackages: {
        version: 1,
        routineReview: true,
        routineConnections: true,
        limits: PACKAGE_LIMITS,
      },
    }),
  )

  const view = async ({ installed, source, owner }: PackageContext) => {
    const [ready, routineChecks] = await Promise.all([
      installed.requirements.length ? deps.ready(source) : new Set<string>(),
      readPackageRoutines(owner, installed),
    ])

    return { ...packageView(installed, ready), ...(routineChecks.length ? { routineChecks } : {}) }
  }

  app.get(`${base}/teams/:teamId/installed`, requireKeyOwner, async (c) => {
    const userId = c.get('userId')
    const teamId = c.req.param('teamId')

    if (!(await getTeamMembership(userId, teamId)))
      throw new AppError(404, 'not_found', 'Team not found')
    const rows = await deps.store.list(teamId, userId)
    const bots = await agentConversations()
      .find(
        {
          sessionId: { $in: rows.map((row) => row.botId) },
          userId,
          teamId,
          archivedAt: { $exists: false },
        },
        { projection: { sessionId: 1, title: 1 } },
      )
      .toArray()
    const names = new Map(bots.map((bot) => [bot.sessionId, bot.title]))

    return c.json({
      bots: rows.flatMap((row) =>
        names.has(row.botId) ? [{ ...row, name: names.get(row.botId) ?? '' }] : [],
      ),
    })
  })

  app.get(`${base}/bots/:botId`, requireKeyOwner, async (c) => {
    const bot = await ownBot(c)
    const context = await readPackage(bot.botId, bot.teamId, deps)

    if (!context) throw missing()

    return c.json(await view(context))
  })

  app.put(`${base}/bots/:botId/memories`, requireKeyOwner, zv('json', memoriesBody), async (c) => {
    const bot = await ownBot(c)
    const { revision, memories } = c.req.valid('json')
    const context = await readPackage(bot.botId, bot.teamId, deps)

    if (!context) throw missing()
    await assertNoSecretInInstructions(memories.map((memory) => memory.text).join('\n'))
    const installed = {
      ...context.installed,
      memories: editedMemories(context.installed.memories, memories, randomUUID),
      revision: revision + 1,
    }

    if (
      context.installed.revision !== revision ||
      !(await deps.store.replace(context.owner, installed, deps.now()))
    )
      throw new AppError(409, 'package_changed', 'These notes changed. Open them again and retry.')

    return c.json(await view({ ...context, installed }))
  })

  app.post(`${base}/bots/:botId/update`, requireKeyOwner, (c) =>
    withBotImportAdmission(async () => {
      const bot = await ownBot(c)
      const bytes = await readBoundedBody(new Response(c.req.raw.body), BUNDLE_LIMITS.uploadBytes)

      if (!bytes) throw new AppError(413, 'import_size_limit', 'Choose a ZIP smaller than 100 MB')
      // Parser failures never echo a filename, secret or host path to the client.
      const archive = await readBotBundle(bytes).catch(() => {
        throw new AppError(400, 'invalid_bot_bundle', 'This package is invalid or unsafe')
      })
      const { installed, ...result } = await updatePackage(
        bot,
        archive,
        packageUpdateSteps(bot, archive),
        deps,
      )

      return c.json({ ...result, version: installed.version })
    }),
  )

  return app
}
