// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  agentConversations,
  getConversationPreviewAttachment,
  markConversationWorkLost,
  restartOnSavedPick,
  setConversationPreviewAttachment,
} from '@/lib/agent/db'
import { savedPick } from '@/lib/agent/db/settings-history'
import { runtimeAddress, sameRuntimeUrl } from '@/lib/agent/devices/local-runtime/address'
import { logEvent } from '@/lib/observability'
import { savedOutputMeta } from '@/mexerica/calm-shutdown/saved-output'
import { noteLineBack } from '@/mexerica/local-turn-disconnect'
import { HandoffContentionError, admitSessionResumeGeneration } from '@/mexerica/handoff-admission'
import { StaleHandoffAbortError } from '@/mexerica/handoff-turn-fence'
import { assertMachineMemoryRoom } from '@/mexerica/machine-memory/admission'
import { keepPickMadeWhileOpening } from '@/mexerica/model-config/opening-pick'
import { assertOwnFolder } from '@/mexerica/computer-access/own-folder'
import { assertPlanLockArmed } from '@/mexerica/plan-first/runtime'
import { assertFolderSeparate } from '@/mexerica/reserved-bots/folders'

import type { HandoffLoadFence, SessionResumeFence } from '@/mexerica/handoff-admission'

import { assertConversationRuntimeAvailable } from './runtime-portability-store'
import { storedPick } from './session-config-options'
import { workspaceDirectory } from './session-context'
import { RUNTIME_CWD } from './team-openab-runtime'

import type { AcpHttpMcpServer } from './openab-acp-client'
import type { OpenAbSessionRuntime, RuntimeDefaults } from './openab-acp-session'
import type { TeamPreviewClient, TeamRuntimeEndpoint } from './team-openab-runtime'

async function assertLoadFenceActive(loadFence: HandoffLoadFence | undefined): Promise<void> {
  if (
    loadFence?.signal?.aborted ||
    (loadFence?.verify && !(await loadFence.verify())) ||
    loadFence?.signal?.aborted
  ) {
    if (await loadFence.isSuperseded?.()) throw new StaleHandoffAbortError()
    throw new HandoffContentionError('Session reservation lost before runtime attach')
  }
}

async function rethrowAttachAbort(
  error: unknown,
  loadFence: HandoffLoadFence | undefined,
): Promise<never> {
  if (
    error instanceof StaleHandoffAbortError &&
    loadFence?.signal?.aborted &&
    !(await loadFence.isSuperseded?.())
  ) {
    throw new HandoffContentionError('Session reservation lost during runtime attach')
  }
  throw error
}

function buildAttachFence(
  generation: number | undefined,
  handoffEpoch: number | undefined,
  loadFence: HandoffLoadFence | undefined,
): SessionResumeFence | undefined {
  if (
    generation === undefined &&
    handoffEpoch === undefined &&
    !loadFence?.reservationToken &&
    !loadFence?.signal
  )
    return undefined

  return {
    ...(generation !== undefined ? { generation } : {}),
    ...(handoffEpoch !== undefined ? { handoffEpoch } : {}),
    ...(loadFence?.reservationToken ? { reservationToken: loadFence.reservationToken } : {}),
    ...(loadFence?.signal ? { signal: loadFence.signal } : {}),
  }
}

/**
 * Reattach to the conversation's durable OpenAB session, or create one. The
 * mapping lives on the conversation doc so ANY backend replica resumes the
 * same inner session. A stale mapping — runtime changed, or the pod behind it
 * restarted and dropped the session — falls through to a fresh session, which
 * is recorded as the new attachment.
 */
export async function attachOpenAbSession(
  client: TeamPreviewClient,
  teamId: string,
  conversationId: string,
  endpoint: TeamRuntimeEndpoint,
  mcpServers: AcpHttpMcpServer[],
  systemPrompt: string | undefined,
  runtime: OpenAbSessionRuntime | undefined,
  onResume?: (sessionId: string, defaults: RuntimeDefaults, workingDirectory?: string) => void,
  confirmBeforeLoad?: () => Promise<HandoffLoadFence | null>,
  /** Its last server died: it may have heard output it never saved. */
  serverDied?: boolean,
): Promise<{
  openabSessionId: string
  fresh: boolean
  /** This call made the session, so nothing was ever sent to it. A lost one is only `fresh`. */
  created?: true
  defaults: RuntimeDefaults
  workingDirectory?: string
  resumeFence?: SessionResumeFence
}> {
  await assertConversationRuntimeAvailable(conversationId)
  const stored = await getConversationPreviewAttachment(conversationId, teamId)

  // The settings a session starts with are fixed with its attachment, so any
  // backend replica recreating it later applies the same ones.
  const conversation = await agentConversations().findOne(
    { sessionId: conversationId, teamId },
    {
      projection: {
        initialSessionConfig: 1,
        settingsHistory: 1,
        botTopicModel: 1,
        workspace: 1,
        mexericaPlanFirst: 1,
        claudeCodePreviewGeneration: 1,
        'claudeCodePreviewContext.handoffEpoch': 1,
      },
    },
  )
  const resumes = stored && sameRuntimeUrl(stored.runtimeUrl, endpoint.url)
  const provider = endpoint.provider ?? runtime?.provider
  const topic = conversation?.botTopicModel ? { model: conversation.botTopicModel.modelId } : {}
  // The same session keeps what it runs; a new one starts on the saved pick.
  const defaults = {
    ...(resumes
      ? storedPick(stored, provider)
      : savedPick({ ...conversation, claudeCodePreview: stored ?? undefined }, provider)),
    ...topic,
  }
  const workingDirectory = workspaceDirectory(conversation, endpoint.runtimeId)

  // Mexerica (MEP-1574): nothing runs in a folder a reserved Bot shares with another session.
  if (workingDirectory)
    await assertFolderSeparate(conversationId, teamId, workingDirectory, endpoint.runtimeId)
  const sessionRuntime = { ...runtime, defaults, ...(workingDirectory && { workingDirectory }) }

  await assertPlanLockArmed(
    conversation?.mexericaPlanFirst,
    endpoint.provider ?? runtime?.provider,
    runtime?.env,
    () => client.initialize(),
  )
  await assertOwnFolder(
    conversationId,
    { runtimeId: endpoint.runtimeId, provider: endpoint.provider ?? runtime?.provider },
    runtime?.env,
    () => client.initialize(),
  )

  // Final serialized fence after acquireClient and DB reads: acquires the session
  // admission claim before confirming MongoDB ownership and holds it through loadSession.
  const rawFence = confirmBeforeLoad ? await confirmBeforeLoad() : undefined

  if (confirmBeforeLoad && !rawFence) {
    throw new StaleHandoffAbortError()
  }
  const loadFence = rawFence ?? undefined
  const received = serverDied && stored ? await savedOutputMeta(stored.openabSessionId) : undefined

  try {
    if (resumes) {
      await assertLoadFenceActive(loadFence)
      const generation = loadFence?.generation ?? conversation?.claudeCodePreviewGeneration
      const handoffEpoch =
        loadFence?.handoffEpoch ?? conversation?.claudeCodePreviewContext?.handoffEpoch

      if (
        generation !== undefined &&
        !admitSessionResumeGeneration(
          `${teamId}:${conversationId}:${stored.openabSessionId}`,
          generation,
          handoffEpoch ?? 0,
        )
      ) {
        throw new StaleHandoffAbortError('Superseded session/resume generation')
      }
      const resumeFence = buildAttachFence(generation, handoffEpoch, loadFence)

      // Resuming may immediately replay output, before the RPC response.
      onResume?.(stored.openabSessionId, defaults, workingDirectory)
      const { alive } = await client
        .loadSession(
          stored.openabSessionId,
          RUNTIME_CWD,
          mcpServers,
          systemPrompt,
          sessionRuntime,
          resumeFence,
          received,
        )
        .catch((error: unknown) => rethrowAttachAbort(error, loadFence))

      // Resume succeeded at the gateway, but the pool may have lost the
      // inner agent session (pod restarted, idle reap). Keep the placement
      // and session id, but treat the turn as fresh so the history preamble
      // restores the conversation's context.
      if (!alive) {
        logEvent('warn', 'agent.openab_session.inner_session_lost', {
          team_id: teamId,
          session_id: conversationId,
          openab_session_id: stored.openabSessionId,
        })
        await markConversationWorkLost(conversationId, teamId, 'session_lost')
      } else if (endpoint.local) void noteLineBack(conversationId, teamId)
      const restarted = alive ? undefined : await restartOnSavedPick(conversationId, teamId)

      return {
        openabSessionId: stored.openabSessionId,
        fresh: !alive,
        defaults: restarted ? { ...restarted, ...topic } : defaults,
        workingDirectory,
        ...(resumeFence ? { resumeFence } : {}),
      }
    }
    await assertLoadFenceActive(loadFence)
    // Mexerica (MEP-997): a machine above its RAM limit starts no new session.
    await assertMachineMemoryRoom(endpoint.runtimeId)
    await assertLoadFenceActive(loadFence)
    const createGen = loadFence?.generation ?? conversation?.claudeCodePreviewGeneration
    const createEpoch =
      loadFence?.handoffEpoch ?? conversation?.claudeCodePreviewContext?.handoffEpoch
    const createFence = buildAttachFence(createGen, createEpoch, loadFence)
    const { sessionId: openabSessionId } = await client
      .createSession(RUNTIME_CWD, mcpServers, systemPrompt, sessionRuntime, createFence)
      .catch((error: unknown) => rethrowAttachAbort(error, loadFence))

    // Revalidate ownership before persisting a new placement so a lost fence cannot overwrite MongoDB.
    await assertLoadFenceActive(loadFence)

    // A new session holds none of the earlier turns. On record until a prompt takes it, so a turn
    // lost before then is resent with the history. Written first: a session is never attached
    // without it.
    await markConversationWorkLost(conversationId, teamId, 'session_lost')

    // Placement is part of the conversation's durable identity. Never start a
    // prompt on process-local state if another replica could not recover this
    // exact runtime/session binding.
    await setConversationPreviewAttachment(conversationId, teamId, {
      openabSessionId,
      // The computer's own address, whoever's turn made it: an owner's check then matches too.
      runtimeUrl: runtimeAddress(endpoint.url),
      runtimeDefaults: defaults,
    })
    if (!stored)
      await keepPickMadeWhileOpening(conversationId, teamId, conversation?.initialSessionConfig)

    return {
      openabSessionId,
      fresh: true,
      created: true,
      defaults,
      workingDirectory,
      ...(createFence ? { resumeFence: createFence } : {}),
    }
  } finally {
    loadFence?.release()
  }
}
