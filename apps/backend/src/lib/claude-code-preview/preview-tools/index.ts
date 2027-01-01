// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- upstream registry with the private topic relay module */
// The Nuphos native tools exposed to the Claude Code runtime, assembled per
// conversation from the same factories the classic agent uses.
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { getConversationMemoryProvider, recordAgentEvent } from '@/lib/agent/db'
import { previewMemoryActivityFrame } from '@/lib/agent/memory-slots/preview-activity'
import { recordPreviewMemoryActivity } from '@/lib/agent/memory-slots/preview-activity-store'
import { createMemoryObserver, resolveTurnFromStamp } from '@/lib/agent/memory-slots/runtime'
import { createTurnMemoryAccumulator } from '@/lib/agent/memory-slots/turn-accumulator'
import { listActivePlansForConversation } from '@/lib/agent/plans'
import { createTodoTools } from '@/lib/agent/todos'
import { createSessionTools } from '@/lib/agent/tools-sessions'
import { createArtifactTool } from '@/lib/agent/tools-skilled/artifact-tool'
import { createChartTool } from '@/lib/agent/tools-skilled/chart-tool'
import { createTeamSkillTools } from '@/lib/agent/tools-team-skills'
import { markOutsideTools } from '@/mexerica/act-alone/outside'
import { routineAgendaModule } from '@/mexerica/routine-agenda/tools'
import { withRenameUndo } from '@/mexerica/act-alone/rename'
import { coordinatesOnly } from '@/mexerica/berga/full-access'
import { personalMemoryOnly, personalMemoryTools } from '@/mexerica/berga/memory'
import { holdAgain } from '@/mexerica/berga/sent-tools'
import {
  leaderTools,
  offeredEmailFollowUp,
  offeredProjectDecisions,
  onlyTool,
  specialistTools,
} from '@/mexerica/berga/tools'
import { botStorageToolModule } from '@/mexerica/bot-storage/tools'
import { botTopicRelayTools } from '@/mexerica/bot-topics/relay-tools'
import { chatMcpStatusModule } from '@/mexerica/chat-mcp-status'
import { savedAnswerToolModule } from '@/mexerica/saved-answers/tool'
import { teamUiCatalog } from '@/mexerica/chat-ui/previews-routes'
import { renderUiTools } from '@/mexerica/chat-ui/render-ui-tool'
import { chatSettingsToolModule } from '@/mexerica/chat-settings/tools'
import { countNativeTools } from '@/mexerica/connector-usage/count'
import { chromeExtensionToolModule } from '@/mexerica/chrome-extension/tool-module'
import { gatedBoxToolModule } from '@/mexerica/command-guard/box-gate'
import { destinationToolModule, guardDestinations } from '@/mexerica/destinations/tool'
import { deviceAppsToolModule } from '@/mexerica/device-apps/tools'
import { calendarToolModule } from '@/mexerica/google-calendar/tools'
import { ottoToolModuleFor } from '@/mexerica/otto/tools'
import { calendlyToolModule } from '@/mexerica/calendly/tools'
import { tregToolModule } from '@/mexerica/official-mcp/treg/tools'
import { todoistToolModule } from '@/mexerica/todoist/tools'
import { driveToolModule } from '@/mexerica/drive/tools'
import { lockWebTools } from '@/mexerica/chrome-extension/web-lock'
import { checkOwnReads } from '@/mexerica/outside-check/own-tools'
import { PLAN_FIRST_TOOLS, inPlanFirst } from '@/mexerica/plan-first/lock'
import { guardProjectReads } from '@/mexerica/plugins/turn-guard'
import { offeredOnly } from '@/mexerica/tool-allow-list'
import { itemJobToolModule } from '@/mexerica/item-jobs/tool'
import { leanToolModules } from '@/mexerica/lean-tools'
import { linearToolModuleFor } from '@/mexerica/linear/tools'
import { inReservedBoundary, reservedToolModules } from '@/mexerica/reserved-bots/tools'
import { ownerDmTurn } from '@/mexerica/memory-control/owner-dm-turn'
import { methodToolModule } from '@/mexerica/memory-methods/tools'
import { newsOnlyToolModule } from '@/mexerica/news-only/tool'
import { notebookToolModule } from '@/mexerica/notebooks/tools'
import { botDataToolModule } from '@/mexerica/bot-data/tool'
import { personalAreasToolModule } from '@/mexerica/personal-areas-tools'
import { projectDeliverablesToolModule } from '@/mexerica/projects/deliverables/tool'
import { pluginTools } from '@/mexerica/plugins/tools'
import { keepPrototype } from '@/mexerica/prototypes/save'
import { withReactionTools } from '@/mexerica/reactions/tools'
import { whilePreparing } from '@/mexerica/request-reads/reads'
import { sessionCheckpointToolModule } from '@/mexerica/session-checkpoint'
import { excerptTurnAudience } from '@/mexerica/search/conversation-excerpt-audience'
import { botPackageToolModule } from '@/mexerica/bot-packages/tools'
import { botPacksToolModule } from '@/mexerica/bot-packs/tools'
import { transcriptionToolModule } from '@/mexerica/transcription/bot-tool-module'
import { voiceAudioToolModule } from '@/mexerica/voice/audio-tools/wiring'
import { brandModules } from '@/mexerica/model-brand'
import { whatsappBotTools } from '@/mexerica/whatsapp'

import { channelsOf } from '../preview-prompt-channels'
import { publishPreviewFrame } from '../run-frame-bridge'

import { toolModuleFromAiSdkTools } from './ai-sdk-adapter'
import { dispatcherModule } from './antigravity-dispatcher'
import { channelInviteToolModule } from './channel-invites'
import { channelToolModule } from './channels'
import { connectorToolModule } from './connectors'
import { decisionToolModule } from './decisions'
import { kubeconfigToolModule } from './kubeconfig'
import { localBrowserToolModule } from './local-browser'
import { skybergaModules } from '@/mexerica/skyberga/wiring'
import { followUpToolModule } from '@/mexerica/workflows/tool-wiring'
import { supportReportToolModule } from '@/mexerica/support-tickets/tools'
import { localCuaToolModule } from './local-cua'
import { localExecToolModule } from './local-exec'
import { resolveMeetingToolModule } from './meetings'
import { memoryAudience } from './memory-audience'
import { guardedMemoryTools } from './memory-guard'
import { reactionToolModule } from './reactions'
import { sessionResourceToolModule } from './session-resources'
import { slackPreviewToolModule } from './slack'
import { stickerToolModule } from './sticker'
import { threadToolModule } from './threads'

import type { PreviewToolContext, PreviewToolModule } from '../preview-tool-context'
import type { MemoryToolContext } from '@/lib/agent/memory-slots/types'

async function settleActivity(tasks: Promise<unknown>[]): Promise<void> {
  try {
    await Promise.all(tasks)
  } catch {
    // Activity is telemetry/provenance. A failed side channel must not turn a
    // successful provider tool call into an MCP error.
    return
  }
}

async function memoryTools(ctx: PreviewToolContext): Promise<Record<string, unknown>> {
  const resolution = await resolveTurnFromStamp({
    readStamp: () => getConversationMemoryProvider(ctx.sessionId),
    lazyStamp: () => {},
    team: { teamId: ctx.teamId },
  })

  if (resolution.kind !== 'active' || !resolution.provider.tools) return {}
  const pendingActivity = new Set<Promise<void>>()
  const publishActivity = (
    activity: 'fetched' | 'saved',
    event: Parameters<typeof recordPreviewMemoryActivity>[3],
  ) => {
    // Autonomous/runtime-background MCP calls have no chat turn to attribute.
    // Their ordinary saved UI frame still comes from the local accumulator.
    if (!ctx.turnKey) return
    const pending = settleActivity([
      publishPreviewFrame(ctx, previewMemoryActivityFrame(activity, event)),
      recordPreviewMemoryActivity(ctx.sessionId, ctx.turnKey, activity, event),
    ])

    pendingActivity.add(pending)
    void pending.finally(() => pendingActivity.delete(pending))
  }
  const accumulator = createTurnMemoryAccumulator({
    providerId: resolution.providerId,
    sessionId: ctx.sessionId,
    userId: ctx.userId,
    teamId: ctx.teamId,
    requestId: `mcp-${randomUUID()}`,
    emitFrame: (frame) => {
      const pending = settleActivity([publishPreviewFrame(ctx, frame)])

      pendingActivity.add(pending)
      void pending.finally(() => pendingActivity.delete(pending))
    },
    recordEvent: recordAgentEvent,
  })
  const observer = createMemoryObserver({
    providerId: resolution.providerId,
    sinks: {
      saved: (event) => {
        accumulator.observer.saved(event)
        publishActivity('saved', event)
      },
      fetched: (event) => {
        accumulator.observer.fetched(event)
        publishActivity('fetched', event)
      },
      // Search telemetry has no turn-finalizer state; record it once on the
      // MCP replica rather than relaying and duplicating the event.
      searched: (event) => {
        accumulator.observer.searched(event)
      },
    },
  })

  const context: MemoryToolContext = {
    userId: ctx.userId,
    teamId: ctx.teamId,
    conversationId: ctx.sessionId,
    observer,
    getActivePlanId: async () => {
      try {
        const plans = await listActivePlansForConversation(ctx.sessionId, {
          teamId: ctx.teamId,
          userId: ctx.userId,
        })

        if (plans.length !== 1) return null
        const [plan] = plans

        return plan ? String(plan.number) : null
      } catch {
        return null
      }
    },
  }

  return guardedMemoryTools(
    resolution.providerId,
    resolution.provider,
    context,
    () => memoryAudience(ctx),
    () => Promise.all(pendingActivity).then(() => {}),
    ctx.turnKey,
    { origin: ctx.turnOrigin, human: ctx.turnHuman, ownerPost: () => ownerDmTurn(ctx) },
  )
}

/** Every AI SDK tool set the preview adapts, keyed by group for the report. */
export async function previewAiSdkToolSets(
  ctx: PreviewToolContext,
): Promise<Record<string, Record<string, unknown>>> {
  return {
    memory: await memoryTools(ctx),
    // Skill authoring stays a Nuphos tool; discovery and loading are native skills.
    skills: createTeamSkillTools(ctx.userId, ctx.teamId, {
      conversationId: ctx.sessionId,
      ...(ctx.conversationOwnerUserId
        ? { conversationOwnerUserId: ctx.conversationOwnerUserId }
        : {}),
    }),
    chart: { render_chart: createChartTool({ allowedTypes: ctx.chartTypes }) },
    ui: renderUiTools({ ...ctx, uiCatalog: await teamUiCatalog(ctx.teamId, ctx.uiCatalog) }),
    artifact: { render_artifact: createArtifactTool((page) => keepPrototype(ctx, page)) },
    sessions: withRenameUndo(
      createSessionTools(ctx.userId, ctx.sessionId, ctx.teamId, (use) =>
        excerptTurnAudience(ctx, use),
      ),
      ctx,
    ),
    todos: createTodoTools(ctx.conversationOwnerUserId ?? ctx.userId, ctx.sessionId, ctx.teamId),
  }
}

type ModuleFactory = (ctx: PreviewToolContext) => Promise<PreviewToolModule>

// Modules with their own blocking/side-channel semantics, beyond the plain
// AI SDK adaptation above.
export const EXTRA_MODULES: ModuleFactory[] = [
  () => Promise.resolve(sessionResourceToolModule()),
  // Mexerica: where an automation opens one job per item, create_thread also takes the item (MEP-1783).
  (ctx) => itemJobToolModule(ctx, threadToolModule()),
  async (ctx) => channelToolModule((await channelsOf(ctx.sessionId)).length > 0),
  () => Promise.resolve(reactionToolModule()),
  () => Promise.resolve(channelInviteToolModule()),
  resolveMeetingToolModule,
  (ctx) => Promise.resolve(connectorToolModule(ctx)),
  (ctx) => Promise.resolve(gatedBoxToolModule(ctx)),
  () => Promise.resolve(decisionToolModule()),
  () => Promise.resolve(chatMcpStatusModule()),
  // Mexerica: with Full Access, an address found only in outside text waits for the person.
  () => Promise.resolve(destinationToolModule()),
  () => Promise.resolve(chatSettingsToolModule()),
  () => Promise.resolve(deviceAppsToolModule()),
  () => Promise.resolve(calendarToolModule()),
  () => Promise.resolve(routineAgendaModule()),
  (ctx) => ottoToolModuleFor(ctx),
  () => Promise.resolve(calendlyToolModule()),
  () => Promise.resolve(todoistToolModule()),
  (ctx) => tregToolModule(ctx),
  (ctx) => linearToolModuleFor(ctx),
  (ctx) => whatsappBotTools(ctx),
  () => Promise.resolve(kubeconfigToolModule()),
  slackPreviewToolModule,
  localExecToolModule,
  ...skybergaModules(),
  () => Promise.resolve(localCuaToolModule),
  () => Promise.resolve(localBrowserToolModule),
  (ctx) => Promise.resolve(chromeExtensionToolModule(ctx)),
  (ctx) => botStorageToolModule(ctx),
  botTopicRelayTools,
  (ctx) => notebookToolModule(ctx),
  (ctx) => methodToolModule(ctx),
  (ctx) => driveToolModule(ctx),
  (ctx) => pluginTools(ctx),
  (ctx) => transcriptionToolModule(ctx),
  (ctx) => botPacksToolModule(ctx),
  (ctx) => botPackageToolModule(ctx),
  () => Promise.resolve(sessionCheckpointToolModule()),
  (ctx) => voiceAudioToolModule(ctx),
  (ctx) => personalAreasToolModule(ctx),
  () => Promise.resolve(botDataToolModule()),
  (ctx) => projectDeliverablesToolModule(ctx),
  () => Promise.resolve(stickerToolModule()),
  () => Promise.resolve(followUpToolModule()),
  (ctx) => newsOnlyToolModule(ctx),
  () => Promise.resolve(supportReportToolModule()),
  // Mexerica: with research on the person's own key, the automatic search chain is not offered.
  (ctx) => import('@/mexerica/bot-packages/routine-web').then((m) => m.webModule(ctx)),
  (ctx) => import('@/mexerica/images/wiring').then((m) => m.imageToolModule(ctx)),
  (ctx) => import('@/mexerica/images/wiring').then((m) => m.falToolModule(ctx)),
  () => Promise.resolve(savedAnswerToolModule()),
]

/**
 * The modules as the conversation's agent should see them: Antigravity reaches all of
 * them through one dispatcher tool, since it cannot declare them all at once (#5108).
 */
export function toolModulesForRuntime(
  modules: PreviewToolModule[],
  agentRuntime?: string,
  berga = false,
  skyberga = false,
): PreviewToolModule[] {
  return agentRuntime === 'antigravity'
    ? [dispatcherModule(modules)]
    : leanToolModules(modules, agentRuntime, berga, undefined, skyberga)
}

export const previewToolModules = (ctx: PreviewToolContext): Promise<PreviewToolModule[]> =>
  whilePreparing(() => chooseToolModules(ctx))

async function chooseToolModules(ctx: PreviewToolContext): Promise<PreviewToolModule[]> {
  if (ctx.packageRoutine) {
    const { packageRoutineTools } = await import('@/mexerica/bot-packages/routine-tools')

    return toolModulesForRuntime(
      brandModules(
        markOutsideTools(lockWebTools(await packageRoutineTools(ctx), ctx.sessionId), ctx),
      ),
      ctx.agentRuntime,
    )
  }
  if (coordinatesOnly(ctx.bergaRole)) {
    return toolModulesForRuntime(
      brandModules(
        markOutsideTools(
          [
            ...leaderTools(),
            ...(await offeredEmailFollowUp(ctx)),
            ...(await offeredProjectDecisions(ctx)),
            onlyTool(threadToolModule(), 'list_agent_runtimes'),
            onlyTool(decisionToolModule(), 'request_user_decision'),
            savedAnswerToolModule(),
            followUpToolModule(),
            await newsOnlyToolModule(ctx),
            await personalAreasToolModule(ctx),
            routineAgendaModule(),
            personalMemoryOnly(await memoryTools(ctx)),
          ],
          ctx,
        ),
      ),
      ctx.agentRuntime,
    )
  }
  const [sets, extras] = await Promise.all([
    previewAiSdkToolSets(ctx),
    Promise.all(EXTRA_MODULES.map((factory) => factory(ctx))).then((all) => countNativeTools(all)),
  ])
  // Mexerica (MEP-1574): a reserved Bot, and what runs below it, is offered an allow-list only.
  const reserved = await inReservedBoundary(ctx.sessionId)
  const planFirst = await inPlanFirst(ctx.sessionId)
  const guarded = (modules: PreviewToolModule[], turn: PreviewToolContext) => {
    const own = guardProjectReads(modules, turn)
    const bounded = reserved ? reservedToolModules(own) : own

    return planFirst ? offeredOnly(bounded, PLAN_FIRST_TOOLS) : bounded
  }

  return toolModulesForRuntime(
    brandModules(
      // Mexerica: a turn that read a project through Mexerica Plugins keeps it private.
      guarded(
        markOutsideTools(
          [
            // Mexerica: the Berga keeps to the person's own memories, with full access too (MEP-983).
            ...Object.values(
              ctx.bergaRole === 'leader'
                ? { ...sets, memory: personalMemoryTools(sets.memory ?? {}) }
                : sets,
            )
              .filter((tools) => Object.keys(tools).length > 0)
              .map((tools) => toolModuleFromAiSdkTools(tools)),
            // Mexerica: pages and searches are checked for orders, for a person who turned it on (MEP-1744).
            ...checkOwnReads(
              lockWebTools(
                guardDestinations(holdAgain(await withReactionTools(extras, ctx), ctx), ctx),
                ctx.sessionId,
              ),
              ctx,
            ),
            ...(ctx.bergaRole === 'specialist' ? specialistTools() : []),
            // Mexerica: Berga with full access also keeps its coordination tools (MEP-983).
            ...(ctx.bergaRole === 'leader' ? leaderTools() : []),
            ...(await offeredEmailFollowUp(ctx)),
            ...(await offeredProjectDecisions(ctx)),
          ],
          ctx,
        ),
        ctx,
      ),
    ),
    ctx.agentRuntime,
    ctx.bergaRole === 'leader',
    ctx.skybergaChat,
  )
}
