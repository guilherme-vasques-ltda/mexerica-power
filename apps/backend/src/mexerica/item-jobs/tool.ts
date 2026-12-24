// MEP-1783: `check_automation_items`, and the `item` field of create_thread. Both are offered only
// where such an automation runs, and refused outside one of its runs.
import { z } from 'zod'

import { getConversationBySessionId, setConversationArchived } from '@/lib/agent/db'
import { startThreadTurn } from '@/lib/agent/thread-bridge'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { logError } from '@/lib/observability'

import { MAX_ITEMS_PER_CHECK, MAX_JOBS_PER_RUN, itemId, itemSchema } from './item'
import { activeItemRuns, givePlaceBack, takePlace } from './run'
import { runsHere } from './runs-here'
import { jobBegan } from './started'
import {
  claimItem,
  leaveToPerson,
  markSeen,
  planItems,
  runCounts,
  settleOpened,
  triggerItems,
  undoClaim,
} from './store'
import { CHECK_ITEMS_TOOL } from './tool-name'

import type { Item } from './item'
import type { ItemRun } from './run'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'

const automation = z
  .string()
  .optional()
  .describe('Only when <nuphos_item_jobs> names several automations: the one these belong to.')
const checkSchema = z
  .object({
    label: z
      .string()
      .max(200)
      .optional()
      .describe('Short step label in the conversation language.'),
    items: z.array(itemSchema).min(1).max(MAX_ITEMS_PER_CHECK),
    automation,
  })
  .strict()
const openSchema = z.object({ item: itemSchema, automation })

const NOT_HERE =
  'Items belong to the run of an automation that opens one job per item, and this turn is not one. Without `item`, create_thread works as usual.'

type Running = { run: ItemRun; turn: { sessionId: string; teamId: string; turnKey: string } }

async function running(ctx: PreviewToolContext, triggerId?: string): Promise<Running | string> {
  const { sessionId, teamId, turnKey, callerTurnKey } = ctx

  if (!turnKey || (callerTurnKey && callerTurnKey !== turnKey)) return NOT_HERE
  const turn = { sessionId, teamId, turnKey }
  const runs = await activeItemRuns(turn)

  if (!runs.length) return NOT_HERE
  const run =
    triggerId || runs.length > 1 ? runs.find((one) => one.triggerId === triggerId) : runs[0]

  return run
    ? { run, turn }
    : `Pass \`automation\` with one of: ${runs.map((one) => one.triggerId).join(', ')}`
}

const counted = (run: ItemRun) => runCounts(run.triggerId, run.runId)

/** What was handled is marked as seen; what has no place left waits; the rest is for the agent to open. */
async function check({ run }: Running, ctx: PreviewToolContext, sent: Item[]) {
  const items = [...new Map(sent.map((item) => [item.key, item])).values()]
  const planned = await planItems(run.triggerId, items)
  const pending = planned.filter(({ plan }) => plan.do !== 'skip')
  const room = Math.max(0, MAX_JOBS_PER_RUN - run.opened)
  const of = (list: typeof planned) => list.map(({ item }) => item)

  await markSeen(run, ctx, of(planned.filter(({ plan }) => plan.do === 'skip')), 'already')
  await markSeen(run, ctx, of(pending.slice(room)), 'left')

  return {
    open: pending.slice(0, room).map(({ item, row, plan }) => ({
      ...item,
      why: plan.do === 'open' && plan.as === 'new' ? 'new' : 'changed or to do again',
      ...(row?.handledAt && row.jobId ? { previousThreadId: row.jobId } : {}),
    })),
    alreadyHandled: planned.length - pending.length,
    waitingForOwner: planned.flatMap(({ item, plan }) =>
      plan.do === 'skip' && plan.gaveUp ? [item.key] : [],
    ),
    leftForNextRun: pending.slice(room).length,
    soFar: await counted(run),
  }
}

type Answer = Awaited<ReturnType<ToolHandler>>

const failed = (answer: Answer) => (answer as { isError?: boolean }).isError === true

/** The job's own receipt stays first, as its card reads it; the item comes after. */
function withItem(answer: Answer, about: Record<string, unknown>): Answer {
  const { content } = answer as { content?: unknown[] }

  return {
    ...(answer as object),
    content: [...(content ?? []), { type: 'text', text: JSON.stringify(about) }],
  } as Answer
}

/** Finishes an opening a stopped server left behind, on the job it had already made. */
async function resume(ctx: PreviewToolContext, jobId: string, prompt: string) {
  const job = await getConversationBySessionId(jobId)

  if (!job?.delegation?.ready || job.archivedAt) return null

  return startThreadTurn({
    ...ctx,
    targetSessionId: jobId,
    messageId: `delegation-${jobId}`,
    prompt,
  })
}

async function open(
  { run, turn }: Running,
  ctx: PreviewToolContext,
  item: Item,
  args: Record<string, unknown>,
  create: ToolHandler,
): Promise<Answer> {
  const [planned] = await planItems(run.triggerId, [item])
  let { row, plan } = planned!

  if (plan.do === 'skip') {
    await markSeen(run, ctx, [item], 'already')

    return toolResult({
      status: plan.gaveUp ? 'waiting_for_owner' : 'already_handled',
      item: item.key,
      ...(row?.jobId ? { previousThreadId: row.jobId } : {}),
      soFar: await counted(run),
    })
  }
  if (plan.do === 'resume' && row?.jobId && typeof args.prompt === 'string') {
    const resumed = await resume(ctx, row.jobId, args.prompt)

    if (resumed) {
      await settleOpened(row, item.version)

      return toolResult({
        status: resumed.status,
        threadId: row.jobId,
        item: item.key,
        soFar: await counted(run),
      })
    }
  }
  if (!(await takePlace(turn, run.runId))) {
    await markSeen(run, ctx, [item], 'left')

    return toolResult({
      status: 'left_for_next_run',
      item: item.key,
      next: `This run already opened ${String(MAX_JOBS_PER_RUN)} jobs. Open no more; the next run goes on from here.`,
      soFar: await counted(run),
    })
  }
  if (plan.do === 'resume')
    plan = { do: 'open', as: row?.handledAt ? 'redone' : 'new', tries: row?.tries ?? 0 }
  const claimed = await claimItem(run, ctx, item, row, plan)

  if (!claimed) {
    await givePlaceBack(turn, run.runId)
    row = await triggerItems().findOne({ _id: itemId(run.triggerId, item.key) })

    return toolResult({
      status: 'already_handled',
      item: item.key,
      ...(row?.jobId ? { previousThreadId: row.jobId } : {}),
      soFar: await counted(run),
    })
  }
  const undo = async () => {
    await givePlaceBack(turn, run.runId)
    await undoClaim(claimed)
    // A job made and never started would look like work under way.
    await setConversationArchived(claimed.row.jobId!, true, {
      source: 'create_thread',
      userId: ctx.userId,
      agentSessionId: ctx.sessionId,
    }).catch((error: unknown) => {
      logError('mexerica.item_jobs.archive_failed', error, { session_id: ctx.sessionId })
    })
  }
  // An error does not say the job did nothing: only one that surely did not begin gives the item back.
  const settle = async (ok: boolean) => {
    const began = ok
      ? 'yes'
      : await jobBegan({ jobId: claimed.row.jobId!, userId: ctx.userId, made: false })

    if (began === 'yes') await settleOpened(claimed.row)
    else if (began === 'unknown') await leaveToPerson(claimed.row)
    else await undo()

    return began === 'yes'
  }
  let answer: Answer

  try {
    answer = await create({ ...args, requestId: claimed.requestId })
  } catch (error) {
    await settle(false)
    throw error
  }
  const kept = await settle(!failed(answer))

  return withItem(answer, {
    item: item.key,
    handled: kept ? plan.as : 'failed',
    soFar: await counted(run),
  })
}

const checkDefinition = {
  name: CHECK_ITEMS_TOOL,
  description:
    'Tell which items of this automation run still need a job, before opening any. Only in a run of an automation set to open one job per item. ' +
    'Send every item found, in the order they matter. It answers with the items to `open`, how many were already handled and the run’s numbers so far.',
  inputSchema: toolInputJsonSchema(checkSchema),
}

type Definition = {
  name?: string
  inputSchema?: { properties?: Record<string, unknown> }
}

function withItemField(definition: unknown): unknown {
  const { name, inputSchema } = definition as Definition

  if (name !== 'create_thread') return definition
  const { properties } = toolInputJsonSchema(openSchema) as Definition['inputSchema'] & object

  return {
    ...(definition as object),
    inputSchema: {
      ...inputSchema,
      properties: { ...inputSchema?.properties, ...properties },
    },
  }
}

/** The job tools, following items where an automation of this conversation opens one job for each. */
export async function itemJobToolModule(
  ctx: PreviewToolContext,
  jobs: PreviewToolModule,
): Promise<PreviewToolModule> {
  if (!(await runsHere(ctx))) return jobs

  return {
    definitions: [...jobs.definitions.map(withItemField), checkDefinition],
    handlers: (handlerCtx) => {
      const base = jobs.handlers(handlerCtx)
      const create = base.create_thread!

      return {
        ...base,
        create_thread: async (args) => {
          const { item: _item, automation: _automation, ...plain } = args as Record<string, unknown>

          if (_item === undefined) return create(plain)
          const parsed = openSchema.safeParse({ item: _item, automation: _automation })

          if (!parsed.success) return toolError(parsed.error.message)
          const at = await running(handlerCtx, parsed.data.automation)

          return typeof at === 'string'
            ? toolError(at)
            : open(at, handlerCtx, parsed.data.item, plain, create)
        },
        [CHECK_ITEMS_TOOL]: async (args) => {
          const parsed = checkSchema.safeParse(args)

          if (!parsed.success) return toolError(parsed.error.message)
          const at = await running(handlerCtx, parsed.data.automation)

          return typeof at === 'string'
            ? toolError(at)
            : toolResult(await check(at, handlerCtx, parsed.data.items))
        },
      }
    },
  }
}
