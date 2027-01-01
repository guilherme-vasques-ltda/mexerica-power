// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { config } from '@/config'
import { liveChannels } from '@/lib/agent/live-channels'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { getTeamMembership } from '@/lib/identity'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { botOfConversation } from '@/mexerica/bot-storage/bots'
import { normalizeLanguage } from '@/mexerica/error-copy'

import { copy, wikiReadInfo, coverageNote } from './tool-copy'
import { internalBot, internalChannel } from './turn-audience'

import type { DriveDoc, DriveEntry } from './contract'
import type { Coverage } from './wiki-search'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler, ToolResult } from '@/lib/mcp/protocol'
import type { StorageBot } from '@/mexerica/bot-storage/bots'

const MAX_CONTENT = 250_000
const label = z.string().max(200).optional()
const list = z.object({ label, query: z.string().trim().min(1).max(256).optional() }).strict()
const read = z.object({ label, id: z.string().trim().min(1).max(128) }).strict()
const wikiRead = read.extend({ expectedVersion: z.number().int().positive().safe().optional() })
const create = z
  .object({
    label,
    title: z.string().trim().min(1).max(160),
    content: z.string().max(MAX_CONTENT),
    folder: z.string().max(256).optional(),
  })
  .strict()
const patch = read.extend({
  expectedVersion: z.number().int().positive().safe(),
  anchor: z.string().min(1).max(MAX_CONTENT),
  replacement: z.string().max(MAX_CONTENT),
})

const schemas = {
  wiki_search: list,
  wiki_read: wikiRead,
  bot_documents_list: list,
  bot_documents_read: read,
  bot_documents_create: create,
  bot_documents_patch: patch,
}

type Copy = typeof copy.en
type DriveService = {
  listBotDocuments(
    bot: StorageBot,
    wiki: boolean,
    query?: string,
    coverage?: Coverage,
  ): Promise<DriveEntry[]>
  readBotDocument(bot: StorageBot, id: string, wiki: boolean): Promise<DriveDoc>
  createBotDocument(
    bot: StorageBot,
    input: Pick<DriveDoc, 'title' | 'content' | 'folder'>,
  ): Promise<DriveDoc>
  editBotDocument(
    bot: StorageBot,
    id: string,
    expectedVersion: number,
    content: string,
  ): Promise<DriveDoc>
}

async function turnChannels({ userId, sessionId }: PreviewToolContext) {
  const run = await activeRunForSession(userId, sessionId)

  if (run?.actorUserId !== userId) return null

  return liveChannels(userId, run)
}

type Deps = {
  enabled: () => boolean
  member: (userId: string, teamId: string) => Promise<boolean>
  channels: typeof turnChannels
  room: typeof internalChannel
  internalBot: typeof internalBot
  service?: DriveService
}

const defaults: Deps = {
  enabled: () => config.mexericaBotStorage.enabled && config.mexericaBotStorage.shared,
  member: async (userId: string, teamId: string) =>
    Boolean(await getTeamMembership(userId, teamId)),
  channels: turnChannels,
  internalBot,
  room: internalChannel,
}

// Both group and private channel wakes run on the bot session with origin "trigger".
// Only a single, verified owner chat can authorize a channel wake.
export async function driveAudience(ctx: PreviewToolContext, deps: Deps = defaults) {
  const { userId, conversationOwnerUserId = userId } = ctx

  if (
    !deps.enabled() ||
    !ctx.turnKey ||
    !ctx.turnOrigin ||
    ctx.slackThread ||
    userId !== conversationOwnerUserId
  )
    return null
  const channels = await deps.channels(ctx)

  if (!channels || channels.length > 1 || (!channels.length && ctx.turnOrigin !== 'user'))
    return null

  const privateBot = await botInChat(ctx, channels, deps)

  if (privateBot) return { bot: privateBot, room: null }
  const room = channels[0]

  if (!room || ctx.turnOrigin !== 'trigger') return null
  const bot = await botOfConversation(ctx.sessionId, ctx.teamId)

  if (
    !bot ||
    bot.sessionId !== ctx.sessionId ||
    bot.userId !== ctx.userId ||
    !(await deps.member(ctx.userId, ctx.teamId)) ||
    !(await deps.room(bot, room))
  )
    return null

  return { bot, room }
}

async function botInChat(ctx: PreviewToolContext, channels: string[], deps: Deps) {
  const { userId, teamId, sessionId } = ctx
  const chat = channels[0] ?? sessionId
  const bot = await botOfConversation(chat, teamId)

  if (bot?.userId !== userId || (sessionId !== bot.sessionId && sessionId !== chat)) return null
  const dm = channels.length || chat !== bot.sessionId ? chat : undefined

  if (!(await deps.internalBot(bot, dm))) return null

  return (await deps.member(userId, teamId)) ? bot : null
}

function summary({ id, title, folder, version, canEdit }: DriveEntry, wiki: boolean) {
  return { id, title, folder, version, canEdit: !wiki && canEdit }
}

async function edit(
  bot: StorageBot,
  drive: DriveService,
  { id, expectedVersion, anchor, replacement }: z.infer<typeof patch>,
  t: Copy,
): Promise<ToolResult> {
  const doc = await drive.readBotDocument(bot, id, false)

  if (!doc.canEdit || doc.archived) return toolError(t.denied)
  if (doc.version !== expectedVersion) return toolError(t.conflict)
  const start = doc.content.indexOf(anchor)

  // Include overlapping matches, and keep $&, $1 and other replacement text literal.
  if (start < 0 || doc.content.includes(anchor, start + 1)) return toolError(t.anchor)
  const content =
    doc.content.slice(0, start) + replacement + doc.content.slice(start + anchor.length)

  if (content.length > MAX_CONTENT) return toolError(t.size)
  // The service rechecks the grant and expectedVersion at the write.
  const saved = await drive.editBotDocument(bot, id, expectedVersion, content)

  return toolResult({ document: summary(saved, false), note: t.note })
}

function handlers(
  ctx: PreviewToolContext,
  bot: StorageBot,
  deps: Deps,
  t: Copy,
  drive: DriveService,
  room: string | null,
) {
  const allowed = async () => {
    const current = await driveAudience(ctx, deps)

    return current?.bot.sessionId === bot.sessionId && current.room === room
  }
  const run =
    <T>(schema: z.ZodType<T>, work: (input: T) => Promise<ToolResult>): ToolHandler =>
    async (args) => {
      const parsed = schema.safeParse(args)

      if (!parsed.success) return toolError(`${t.invalid} ${z.prettifyError(parsed.error)}`)
      try {
        if (!(await allowed())) return toolError(t.denied)
        const result = await work(parsed.data)

        return (await allowed()) ? result : toolError(t.denied)
      } catch (error) {
        const { status, code } = (error ?? {}) as { status?: number; code?: string }

        if (code === 'drive_host_offline' || code === 'drive_host_outdated')
          return toolError(t.offline)
        if (code === 'drive_no_place' || code === 'drive_choose_host') return toolError(t.noPlace)
        if (status === 409) return toolError(t.conflict)
        if (status === 400) return toolError(t.invalid)
        if (status === 413) return toolError(t.size)

        return toolError(t.denied)
      }
    }
  const listing = (wiki: boolean) =>
    run(list, async ({ query }) => {
      const coverage: Coverage = { unread: 0 }
      const docs = wiki
        ? await drive.listBotDocuments(bot, true, query, coverage)
        : await drive.listBotDocuments(bot, false, query)

      const note =
        wiki && !room ? coverageNote(t, query, docs.length, coverage, ctx.lookupLimit) : t.note
      const result = {
        ...(wiki && query ? coverage : {}),
        documents: docs.map((doc) => summary(doc, wiki)),
        ...(wiki && query && !docs.length && (room || !coverage.near) ? { hint: t.none } : {}),
        note: wiki ? [note, t.companyOnly].join(' ') : note,
      }

      return toolResult(result, wiki ? 'compact' : undefined)
    })
  const reading = (wiki: boolean) =>
    run<z.infer<typeof wikiRead>>(wiki ? wikiRead : read, async ({ id, expectedVersion }) => {
      const doc = await drive.readBotDocument(bot, id, wiki)
      const document = { ...summary(doc, wiki), content: doc.content }
      const info = wiki ? wikiReadInfo(t, doc.version, expectedVersion) : { note: t.note }

      return toolResult({ document, ...info }, wiki ? 'compact' : undefined)
    })

  return {
    wiki_search: listing(true),
    wiki_read: reading(true),
    bot_documents_list: listing(false),
    bot_documents_read: reading(false),
    bot_documents_create: run(create, async ({ title, content, folder = '' }) => {
      const doc = await drive.createBotDocument(bot, { title, content, folder })

      return toolResult({ document: summary(doc, false), note: t.note })
    }),
    bot_documents_patch: run(patch, (input) => edit(bot, drive, input, t)),
  } satisfies Record<keyof typeof schemas, ToolHandler>
}

const EMPTY: PreviewToolModule = { definitions: [], handlers: () => ({}) }

export async function driveToolModule(
  ctx: PreviewToolContext,
  overrides: Partial<Deps> = {},
): Promise<PreviewToolModule> {
  const deps = { ...defaults, ...overrides }
  const currentAudience = await driveAudience(ctx, deps).catch(() => null)

  const t = normalizeLanguage(ctx.locale) === 'pt-BR' ? copy['pt-BR'] : copy.en

  if (!currentAudience) {
    if (!ctx.turnHuman || ctx.turnOrigin !== 'user' || ctx.browserBotId) return EMPTY
    const { taskWikis } = await import('./task-wikis')

    return (await taskWikis(ctx, deps, t, list, wikiRead).catch(() => null)) ?? EMPTY
  }
  const { bot, room } = currentAudience
  const drive: DriveService = deps.service ?? (await import('./service'))

  return {
    definitions: (Object.keys(schemas) as (keyof typeof schemas)[])
      .filter((name) => !room || name.startsWith('wiki_'))
      .map((name) => ({
        name,
        description: `${t[name]} ${t.note}`,
        inputSchema: toolInputJsonSchema(schemas[name]),
      })),
    handlers: (current): Record<string, ToolHandler> => {
      if (
        current.userId !== bot.userId ||
        current.teamId !== bot.teamId ||
        current.sessionId !== ctx.sessionId ||
        current.turnKey !== ctx.turnKey
      )
        return {}

      const tools = handlers(current, bot, deps, t, drive, room)

      return room ? { wiki_search: tools.wiki_search, wiki_read: tools.wiki_read } : tools
    },
  }
}
