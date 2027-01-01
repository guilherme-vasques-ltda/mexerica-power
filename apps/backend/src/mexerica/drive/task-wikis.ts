// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/access'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { getTeamMembers } from '@/lib/identity'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { storageContext } from '../bot-storage/context'
import { externalLinks, internal } from '../internal-audience'
import { preferences } from '../memory-control/settings'
import { canSeeProject } from '../projects/access'
import { notesReachEveryReader, readNotes } from '../projects/prompt'
import { mongoProjectStore } from '../projects/store'
import { withheldDecisions } from '../projects/withheld'

import { actorFor } from './access'
import { listFor } from './catalog'
import { readFor } from './service'
import { projectWikiNote, wikiReadInfo, coverageNote } from './tool-copy'
import { wikiMatcher } from './wiki-search'

import type { copy } from './tool-copy'
import type { Coverage } from './wiki-search'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler, ToolResult } from '@/lib/mcp/protocol'

type Context = PreviewToolContext
type Gate = {
  enabled: () => boolean
  channels: (ctx: Context) => Promise<string[] | null>
}

async function access(ctx: Context, gate: Gate) {
  const { teamId, userId, sessionId, turnKey } = ctx

  if (
    !gate.enabled() ||
    !config.projectNotes ||
    !config.wikiReferences ||
    !turnKey ||
    !ctx.turnHuman ||
    ctx.turnOrigin !== 'user' ||
    ctx.slackThread ||
    (ctx.callerTurnKey && ctx.callerTurnKey !== turnKey) ||
    (ctx.callerTurnOrigin && ctx.callerTurnOrigin !== 'user') ||
    (ctx.conversationOwnerUserId && ctx.conversationOwnerUserId !== userId)
  )
    return null

  const room = await getConversationBySessionId(sessionId)
  const projectId = room?.mexericaProjectId
  const active = room?.claudeCodePreviewContext

  if (
    !room ||
    !projectId ||
    room.teamId !== teamId ||
    room.userId !== userId ||
    active?.activeTurnKey !== turnKey ||
    active.activeTurnOrigin !== 'user' ||
    !active.activeTurnHuman ||
    room.kind ||
    isBot(room) ||
    room.botTopicOf ||
    room.projectBotOf ||
    room.projectBotId ||
    room.parentSessionId ||
    room.delegation ||
    room.originChannelIds?.length ||
    room.agentSessionIds?.length ||
    room.metadata?.source !== 'app'
  )
    return null

  const [channels, project, members, links, prefs] = await Promise.all([
    gate.channels(ctx),
    mongoProjectStore.get(teamId, projectId),
    getTeamMembers(teamId),
    externalLinks([sessionId]),
    preferences({ teamId, userId }),
  ])

  if (
    channels?.length !== 0 ||
    !project ||
    !internal(room, teamId, links) ||
    prefs.temporaryTasks.includes(sessionId) ||
    prefs.ignoredSources.includes(sessionId) ||
    !canSeeProject(project, userId) ||
    !notesReachEveryReader(room, project, links.has(sessionId))
  )
    return null
  const roster = new Set(members.map((member) => member.id))

  if (![userId, ...(room.participantIds ?? [])].every((id) => roster.has(id))) return null

  return { room, project }
}

// A job is not a storage Bot. It gets only the published view and its own trusted project notes.
export async function taskWikis(
  ctx: Context,
  gate: Gate,
  t: typeof copy.en,
  list: z.ZodType<{ query?: string }>,
  read: z.ZodType<{ id: string; expectedVersion?: number }>,
): Promise<PreviewToolModule | null> {
  const initial = await access(ctx, gate)

  if (!initial) return null
  const projectId = initial.project._id
  const schemas = { wiki_search: list, wiki_read: read, project_wiki_search: list }

  return {
    definitions: (Object.keys(schemas) as (keyof typeof schemas)[]).map((name) => ({
      name,
      description: `${t[name]} ${t.note}`,
      inputSchema: toolInputJsonSchema(schemas[name]),
    })),
    handlers: (current): Record<string, ToolHandler> => {
      if (
        current.sessionId !== ctx.sessionId ||
        current.userId !== ctx.userId ||
        current.teamId !== ctx.teamId ||
        current.turnKey !== ctx.turnKey
      )
        return {}
      const run =
        <T>(
          schema: z.ZodType<T>,
          work: (
            args: T,
            scope: NonNullable<Awaited<ReturnType<typeof access>>>,
          ) => Promise<ToolResult>,
        ): ToolHandler =>
        async (args) => {
          const parsed = schema.safeParse(args)

          if (!parsed.success) return toolError(`${t.invalid} ${z.prettifyError(parsed.error)}`)
          try {
            const scope = await access(current, gate)

            if (scope?.project._id !== projectId) return toolError(t.denied)
            const result = await work(parsed.data, scope)

            return (await access(current, gate))?.project._id === projectId
              ? result
              : toolError(t.denied)
          } catch {
            return toolError(t.denied)
          }
        }
      const actor = () => actorFor(ctx.teamId, ctx.userId)

      return {
        wiki_search: run(list, async ({ query }) => {
          const coverage: Coverage = { unread: 0 }
          const rows = await listFor(storageContext(), await actor(), true, query, coverage)

          return toolResult(
            {
              ...(query ? coverage : {}),
              documents: rows.map(({ id, title, version }) => ({ id, title, version })),
              note: coverageNote(t, query, rows.length, coverage, current.lookupLimit),
            },
            'compact',
          )
        }),
        wiki_read: run(read, async ({ id, expectedVersion }) => {
          const { title, version, content } = await readFor(
            storageContext(),
            await actor(),
            id,
            'wiki',
          )

          return toolResult(
            {
              document: { id, title, version, content },
              ...wikiReadInfo(t, version, expectedVersion),
            },
            'compact',
          )
        }),
        project_wiki_search: run(list, async ({ query }, { room, project }) => {
          const { notes, withheld } = await readNotes(room, project, 'wiki')
          const matches = query && wikiMatcher(query)
          const entries = matches ? notes.filter(({ text }) => matches(text)) : notes
          const note = projectWikiNote(t, query, entries.length)

          return toolResult(
            {
              project: project.name,
              entries,
              ...(query && !entries.length ? { hint: t.none } : {}),
              ...(withheld ? { withheld: withheldDecisions(withheld) } : {}),
              note,
            },
            'compact',
          )
        }),
      }
    },
  }
}
