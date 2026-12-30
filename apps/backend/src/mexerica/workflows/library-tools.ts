import { z } from 'zod'

import { agentConversations } from '@/lib/agent/db'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { askMark } from '@/mexerica/chrome-extension/asker'
import { canDecideOnRun } from './management'
import { canEditProject } from '@/mexerica/projects/access'
import { mongoProjectStore } from '@/mexerica/projects/store'

import { MAX_INSTRUCTIONS, MAX_NAME, MAX_PROMPT, MAX_STAGES, MAX_TITLE } from './policy'
import { onlyOwnerReads } from './repair/audience'
import { createWorkflow } from './service'
import { workflows } from './store'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

export const WORKFLOW_LIST = 'workflow_list'
export const WORKFLOW_DRAFT = 'workflow_save_draft'

const drafts = z
  .object({
    name: z.string().trim().min(1).max(MAX_NAME),
    steps: z
      .discriminatedUnion('kind', [
        z
          .object({
            kind: z.literal('agent_step'),
            title: z.string().trim().min(1).max(MAX_TITLE),
            instructions: z.string().trim().min(1).max(MAX_INSTRUCTIONS),
          })
          .strict(),
        z
          .object({
            kind: z.literal('human_approval'),
            title: z.string().trim().min(1).max(MAX_TITLE),
            prompt: z.string().trim().min(1).max(MAX_PROMPT),
          })
          .strict(),
      ])
      .array()
      .min(1)
      .max(MAX_STAGES),
  })
  .strict()

async function currentProject(ctx: PreviewToolContext) {
  const { sessionId, teamId, userId } = ctx
  const room = await agentConversations().findOne(
    { sessionId, teamId, userId, archivedAt: { $exists: false } },
    { projection: { mexericaProjectId: 1 } },
  )
  const id = room?.mexericaProjectId

  if (!id) return null

  const [project, member] = await Promise.all([
    mongoProjectStore.get(teamId, id),
    getTeamMembership(userId, teamId),
  ])

  return project && member && canDecideOnRun(project, userId, member.role)
    ? { project, role: member.role }
    : null
}

export const libraryToolModule = (): PreviewToolModule => ({
  definitions: [
    {
      name: WORKFLOW_LIST,
      description:
        'Find enabled workflows bound to this project conversation before making a new one. ' +
        'If requiresConfirmationReference is true, ask for the exact request reference before starting. Never infer it from free text.',
      inputSchema: toolInputJsonSchema(z.object({}).strict()),
    },
    {
      name: WORKFLOW_DRAFT,
      description:
        'When the person explicitly asks to save a workflow, save a disabled draft in their private project. ' +
        'Use only the steps and facts they authorized for reuse. Never copy secrets or full messages. ' +
        'This does not start a run. Tell them where to review it in Project → Workflows.',
      inputSchema: toolInputJsonSchema(drafts),
    },
  ],
  handlers: (ctx) => ({
    [WORKFLOW_LIST]: async () => {
      const access = await currentProject(ctx)

      if (!access || (await askMark(ctx)).askedByOthers || !(await onlyOwnerReads(ctx)))
        return toolError('Workflows require a private project conversation you own.')

      const list = await workflows()
        .find({
          teamId: ctx.teamId,
          projectId: access.project._id,
          sessionId: ctx.sessionId,
          createdBy: ctx.userId,
          enabled: true,
        })
        .project({ name: 1, revision: 1, 'stages.title': 1, 'stages.kind': 1 })
        .sort({ updatedAt: -1 })
        .limit(30)
        .toArray()

      return toolResult({
        workflows: list.map((row) => ({
          id: row._id.toHexString(),
          name: row.name,
          revision: row.revision,
          requiresConfirmationReference: row.stages.some(
            (step: { kind: string }) => step.kind === 'confirmation_wait',
          ),
          steps: row.stages.map((step: { title: string }) => step.title),
        })),
      })
    },
    [WORKFLOW_DRAFT]: async (args) => {
      const parsed = drafts.safeParse(args)

      if (!parsed.success)
        return toolError('Use an agent or approval step with a title and instructions.')
      if (!ctx.turnHuman || (await askMark(ctx)).askedByOthers)
        return toolError('Ask the owner to request this draft from their conversation.')

      const access = await currentProject(ctx)

      if (
        !access ||
        access.project.visibility !== 'private' ||
        !canEditProject(access.project, ctx.userId, access.role) ||
        !(await onlyOwnerReads(ctx))
      )
        return toolError('Save this draft from a private project conversation you own.')

      try {
        const result = await createWorkflow(ctx.teamId, access.project._id, ctx.userId, {
          name: parsed.data.name,
          sessionId: ctx.sessionId,
          stages: parsed.data.steps.map((step, index: number) => ({
            ...step,
            key: `step-${String(index + 1)}`,
          })),
          enabled: false,
        })

        return toolResult({
          id: result._id.toHexString(),
          name: result.name,
          revision: result.revision,
          enabled: false,
        })
      } catch (error) {
        if (error instanceof AppError) return toolError(error.message)
        throw error
      }
    },
  }),
})
