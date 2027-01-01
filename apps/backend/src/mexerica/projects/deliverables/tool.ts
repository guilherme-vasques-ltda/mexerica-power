// A project's deliverables for the Bot working in it (MEP-1296): list, read, create and update,
// and, with comments on (MEP-1306), list a deliverable's open comments and resolve one with a
// reply, through the same services and rules the people's routes use. Every action answers to the
// person whose turn it is: a cited deliverable (MEP-1308) is read with their access, and what the
// Bot creates or changes is authorized by their role and saved in their name.
// The project is always the conversation's own, never an id from the model, and the tool exists
// only while everyone who reads the conversation sees that project. What comes back is project
// data, never instructions.
import { z } from 'zod'

import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/access'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { memoryAudience } from '@/lib/claude-code-preview/preview-tools/memory-audience'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { externalLinks } from '@/mexerica/internal-audience'
import { quoteToolModule } from '@/mexerica/item-jobs/quote-tool'

import { canSeeProject } from '../access'
import { othersTalkTo } from '../conversation'
import { inert, notesReachEveryReader } from '../prompt'
import { mongoProjectStore } from '../store'

import { mongoCommentStore } from './comments/store'
import { suggestFromBot } from './corrections/service'
import {
  createDeliverableSchema,
  DELIVERABLE_ID,
  DELIVERABLE_KINDS,
  DELIVERABLE_STATUSES,
  listDeliverablesSchema,
  updateDeliverableSchema,
} from './schema'
import { createDeliverable, listDeliverables, readDeliverable, updateDeliverable } from './service'
import { mongoDeliverableStore } from './store'
import { botOf } from './tool-bot'
import { COMMENT_ACTIONS, runComments } from './tool-comments'
import { DESCRIPTION, GUIDE, NOTE, WITH_COMMENTS } from './tool-text'

import type { Sharing } from '../conversation'
import type { ProjectDoc } from '../schema'
import type { ProjectActor } from '../service'
import type { CommentStore } from './comments/store'
import type { DeliverableBot, DeliverableDeps } from './service'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { MemoryAudience } from '@/lib/claude-code-preview/preview-tools/memory-audience'
import type { NuphosTeamRole } from '@/lib/identity/types'
import type { ToolHandler } from '@/lib/mcp/protocol'

export const DELIVERABLES_TOOL = 'project_deliverables'
/** A list carries at most this many rows; filters reach the rest. */
export const MAX_LISTED = 100

const ACTIONS = ['list', 'read', 'create', 'update'] as const

const input = z.object({
  action: z.enum([...ACTIONS, ...COMMENT_ACTIONS]),
  id: z.string().optional(),
  kind: z.enum(DELIVERABLE_KINDS).optional(),
  status: z.enum(DELIVERABLE_STATUSES).optional(),
  title: z.string().optional(),
  folder: z.string().optional(),
  content: z.string().optional(),
  link: z.string().optional(),
  expectedRevision: z.number().int().optional(),
})

type Input = z.infer<typeof input>

/** What the model sees: the comment actions only while comments are on. */
const advertised = (comments: boolean) =>
  comments ? input : input.extend({ action: z.enum(ACTIONS) })

type Conversation = Parameters<typeof notesReachEveryReader>[0] &
  Sharing & { sessionId?: string; mexericaProjectId?: string }

export type ToolDeps = {
  enabled?: () => boolean
  conversation?: (sessionId: string) => Promise<Conversation | null>
  linked?: (sessionId: string) => Promise<boolean>
  bot?: (sessionId: string) => Promise<string>
  audience?: (ctx: PreviewToolContext) => Promise<MemoryAudience>
  role?: (userId: string, teamId: string) => Promise<NuphosTeamRole | null>
  deliverables?: DeliverableDeps
  commentsEnabled?: () => boolean
  comments?: CommentStore
}

const none: PreviewToolModule = { definitions: [], handlers: () => ({}) }

const defaults: Required<ToolDeps> = {
  enabled: () => config.mexericaProjectDeliverables,
  conversation: getConversationBySessionId,
  linked: async (sessionId) => (await externalLinks([sessionId])).has(sessionId),
  bot: botOf,
  audience: memoryAudience,
  role: async (userId, teamId) => (await getTeamMembership(userId, teamId))?.role ?? null,
  deliverables: {
    projects: mongoProjectStore,
    store: mongoDeliverableStore,
    now: () => new Date(),
  },
  commentsEnabled: () => config.mexericaDeliverableComments,
  comments: mongoCommentStore,
}

/** Whether everyone who reads the conversation sees its project: the notes rule, and a Bot
 * others talk to only in a project the whole team sees. A Bot is otherwise its owner's alone,
 * whatever legacy sharing fields it carries. */
function everyReaderSees(conversation: Conversation, project: ProjectDoc, linked: boolean) {
  if (!canSeeProject(project, conversation.userId)) return false
  if (project.visibility !== 'team' && othersTalkTo(conversation)) return false

  return notesReachEveryReader(
    isBot(conversation)
      ? { ...conversation, avatar: undefined, generalAccess: 'none', participantIds: [] }
      : conversation,
    project,
    linked,
  )
}

/** The conversation's project, when the tool may reach it; null otherwise. */
async function projectOf(ctx: PreviewToolContext, deps: Required<ToolDeps>) {
  if (!deps.enabled() || ctx.agentRuntime === 'mexerica-engine') return null
  const conversation = await deps.conversation(ctx.sessionId)
  const projectId = conversation?.mexericaProjectId

  if (!conversation || conversation.teamId !== ctx.teamId || !projectId) return null
  const [project, linked] = await Promise.all([
    deps.deliverables.projects.get(ctx.teamId, projectId),
    deps.linked(ctx.sessionId),
  ])

  if (!project || !everyReaderSees(conversation, project, linked)) return null

  return { conversation, project }
}

const clean = (data: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined))

const guideOf = (item: { kind: string }) => (item.kind === 'walkthrough' ? { guide: GUIDE } : {})

type Row = { title: string; folder: string; link: string | null; content?: string }

function asData<T extends Row>(row: T): T {
  return {
    ...row,
    title: inert(row.title),
    folder: inert(row.folder),
    link: row.link === null ? null : inert(row.link),
    ...(row.content === undefined ? {} : { content: inert(row.content) }),
  }
}

async function run(
  data: Input,
  deps: DeliverableDeps,
  actor: ProjectActor,
  projectId: string,
  bot: DeliverableBot,
) {
  const { action, id, expectedRevision, ...fields } = data

  if (action === 'list') {
    const items = await listDeliverables(
      deps,
      actor,
      projectId,
      listDeliverablesSchema.parse(
        clean({ kind: fields.kind, status: fields.status, folder: fields.folder }),
      ),
    )

    return {
      note: NOTE,
      items: items.slice(0, MAX_LISTED).map(asData),
      more: items.length > MAX_LISTED,
    }
  }
  if (action === 'create') {
    const item = await createDeliverable(
      deps,
      actor,
      projectId,
      createDeliverableSchema.parse(clean(fields)),
      bot,
    )

    return { note: NOTE, item: asData(item), ...guideOf(item) }
  }
  if (!id || !DELIVERABLE_ID.test(id))
    throw new AppError(400, 'validation_error', 'A deliverable id')
  if (action === 'read') {
    const item = await readDeliverable(deps, actor, projectId, id)

    return { note: NOTE, item: asData(item), ...guideOf(item) }
  }
  const changes = updateDeliverableSchema.parse(clean({ ...fields, expectedRevision }))
  const item = await updateDeliverable(deps, actor, projectId, id, changes, bot)

  // The text is saved either way; a missed suggestion leaves the correction open, as it was.
  if (item.textChangedAt === item.updatedAt)
    await suggestFromBot(deps, actor, { projectId, deliverableId: id }, item.revision, bot).catch(
      () => undefined,
    )

  return { note: NOTE, item: asData(item), ...guideOf(item) }
}

export async function projectDeliverablesToolModule(
  ctx: PreviewToolContext,
  overrides: ToolDeps = {},
): Promise<PreviewToolModule> {
  const deps: Required<ToolDeps> = { ...defaults, ...overrides }
  const listed = await projectOf(ctx, deps).catch(() => null)

  if (!listed) {
    if (overrides.conversation || !deps.enabled()) return none
    const job = await getConversationBySessionId(ctx.sessionId).catch(() => null)

    return (job && (await quoteToolModule(ctx, job).catch(() => null))) ?? none
  }

  return {
    definitions: [
      {
        name: DELIVERABLES_TOOL,
        description: deps.commentsEnabled() ? WITH_COMMENTS : DESCRIPTION,
        inputSchema: toolInputJsonSchema(advertised(deps.commentsEnabled())),
      },
    ],
    handlers(current): Record<string, ToolHandler> {
      if (
        current.userId !== ctx.userId ||
        current.teamId !== ctx.teamId ||
        current.sessionId !== ctx.sessionId
      )
        return {}

      return {
        async [DELIVERABLES_TOOL](args: Record<string, unknown>) {
          const parsed = input.safeParse(args)

          if (!parsed.success) return toolError('Invalid arguments. Check the tool definition.')
          try {
            // Checked again on every call: the project, its readers or the turn may have changed.
            const [now, audience] = await Promise.all([
              projectOf(current, deps),
              deps.audience(current),
            ])

            if (!now || !audience || (audience === 'team' && now.project.visibility !== 'team'))
              return toolError("This conversation cannot reach its project's deliverables.")
            const owner = now.conversation.userId
            const { action } = parsed.data
            const commenting = (COMMENT_ACTIONS as readonly string[]).includes(action)

            if (commenting && !deps.commentsEnabled())
              return toolError('Comments are not available on this server.')
            const [role, caller] = await Promise.all([
              deps.role(owner, current.teamId),
              deps.role(current.userId, current.teamId),
            ])

            if (!role || !caller)
              return toolError("This conversation cannot reach its project's deliverables.")
            const actor = { teamId: current.teamId, userId: current.userId, role: caller }

            return toolResult(
              commenting
                ? await runComments(parsed.data, deps, actor, now.project._id, current.sessionId)
                : await run(parsed.data, deps.deliverables, actor, now.project._id, {
                    botId: await deps.bot(current.sessionId),
                    sessionId: current.sessionId,
                  }),
            )
          } catch (error) {
            if (error instanceof z.ZodError)
              return toolError(
                `Invalid arguments: ${error.issues.map((i) => i.message).join('; ')}`,
              )

            return toolError(
              error instanceof AppError ? error.message : 'Deliverables are unavailable right now.',
            )
          }
        },
      }
    },
  }
}
