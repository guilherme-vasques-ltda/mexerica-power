import { randomUUID } from 'node:crypto'

import { getConversationBySessionId } from '@/lib/agent/db'
import { liveAttachment } from '@/lib/agent/db/shared'
import { sameRuntimeUrl } from '@/lib/agent/devices/local-runtime/address'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/conversation-chat-route'
import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import { workspaceDirectory } from '@/lib/claude-code-preview/session-context'
import { steerNotInjected } from '@/lib/claude-code-preview/steer-refusal'
import { runtimeRoute } from '@/lib/claude-code-preview/team-openab-runtime'
import { deliverFencedSteer } from '@/mexerica/connector-provenance-steer'
import { revokeTypedTurn } from '@/mexerica/owner-typed'

import { workspaceRoot } from './activity'
import { fileTouchIndex } from './index'
import { observeFileTouchTurn } from './turn'

import type { FileTouchScope } from './index'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import type { PromptTurnArgs } from '@/lib/claude-code-preview/prompt-turn-args'
import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

const defaultDeps = {
  conversation: getConversationBySessionId,
  resolve: resolveConversationChatRuntime,
  connect: (options: Parameters<typeof OpenAbAcpClient.connect>[0]) =>
    OpenAbAcpClient.connect(options),
  steer: deliverFencedSteer<Record<string, unknown>>,
}

type Deps = Omit<typeof defaultDeps, 'connect'> & {
  connect: (
    options: Parameters<typeof OpenAbAcpClient.connect>[0],
  ) => Promise<Pick<OpenAbAcpClient, 'close' | 'initialize' | 'steerSession'>>
}

function supportsQuietSteer(result: Record<string, unknown>): boolean {
  const capabilities = result.agentCapabilities as { _meta?: Record<string, unknown> } | undefined

  return capabilities?._meta?.['ai.mexerica/quietBoundSteer'] === 1
}

type LiveTarget = {
  turnKey: string
  runtimeUrl: string
  active: () => boolean
}

export async function steerFileNotice(
  scope: FileTouchScope,
  target: LiveTarget,
  text: string,
  deps: Deps = defaultDeps,
): Promise<'delivered' | 'defer' | 'discard'> {
  let client: Awaited<ReturnType<typeof deps.connect>> | undefined
  let attempted = false
  let refusedBeforeDelivery = false

  try {
    if (!target.active()) return 'defer'
    const conversation = await deps.conversation(scope.sessionId)
    const attachment = liveAttachment(conversation)

    if (
      !conversation ||
      conversation.teamId !== scope.teamId ||
      conversation.userId !== scope.ownerId ||
      conversation.archivedAt ||
      conversation.runtimeId !== scope.runtimeId ||
      workspaceRoot(workspaceDirectory(conversation, scope.runtimeId)) !== scope.root ||
      attachment?.openabSessionId !== scope.attachmentId ||
      !sameRuntimeUrl(attachment.runtimeUrl, target.runtimeUrl)
    )
      return 'discard'
    if (conversation.claudeCodePreviewContext?.activeTurnKey !== target.turnKey) return 'defer'
    const { endpoint } = await deps.resolve(scope.teamId, conversation, {
      purpose: 'steer',
      userId: scope.actorId,
    })

    if (
      !endpoint ||
      endpoint.runtimeId !== scope.runtimeId ||
      runtimeRoute(endpoint) !== scope.runtimeRoute
    )
      return 'discard'
    client = await deps.connect({ ...endpoint, connectTimeoutMs: 3_000, callTimeoutMs: 15_000 })
    const control = client

    if (!supportsQuietSteer(await control.initialize()) || !target.active()) return 'defer'
    const messageId = randomUUID()

    await deps.steer({
      sessionId: scope.sessionId,
      expectedTurnKey: target.turnKey,
      messageId,
      send: async (turnKey) => {
        if (!target.active()) return { outcome: 'refused', preDeliveryRefusal: true }
        attempted = true

        return control.steerSession(scope.attachmentId, text, messageId, [], '', turnKey, {
          quiet: true,
        })
      },
      checkRefused: (result) => {
        refusedBeforeDelivery = result.preDeliveryRefusal === true && result.outcome !== 'injected'

        return steerNotInjected(result)
      },
    })

    return 'delivered'
  } catch {
    return !attempted || refusedBeforeDelivery ? 'defer' : 'discard'
  } finally {
    client?.close()
  }
}

export function prepareFileTouchTurn(
  session: TeamSession,
  {
    userId: actorId,
    turnKey,
    signal,
    compaction,
  }: Pick<PromptTurnArgs, 'userId' | 'turnKey' | 'signal' | 'compaction'>,
  activeTurn: NonNullable<TeamSession['activeTurn']>,
  fresh: boolean,
  revoke = revokeTypedTurn,
) {
  if (compaction) return
  const active = () => session.activeTurn === activeTurn && !activeTurn.cancelled && !signal.aborted
  const runtimeId = session.endpoint.runtimeId
  const root = workspaceRoot(session.runtime?.workingDirectory)

  if (!runtimeId || !root) {
    fileTouchIndex.release(session.teamId, session.conversationId)

    return
  }
  const scope = {
    teamId: session.teamId,
    sessionId: session.conversationId,
    runtimeId,
    root,
    ownerId: session.conversationOwnerUserId ?? session.userId,
    actorId,
    attachmentId: session.openabSessionId,
    runtimeRoute: runtimeRoute(session.endpoint),
  }

  if (fresh) fileTouchIndex.release(scope.teamId, scope.sessionId)
  let supportsSteer = false
  let handle: ReturnType<typeof fileTouchIndex.start> | undefined
  let pending: ReturnType<typeof fileTouchIndex.pending>
  const observe = observeFileTouchTurn(root, (touch) => {
    if (active()) handle?.record(touch)
  })

  return {
    async lead() {
      if (!turnKey) return
      const notice = fileTouchIndex.pending(scope)

      if (!notice) return
      const authorized = await revoke({
        teamId: scope.teamId,
        sessionId: scope.sessionId,
        turnKey,
      }).catch(() => false)

      if (!authorized || !notice.valid()) return
      pending = notice

      return notice.text
    },
    accepted() {
      if (!active()) return
      pending?.accepted()
      handle = fileTouchIndex.start(
        scope,
        (text) =>
          turnKey
            ? steerFileNotice(scope, { turnKey, runtimeUrl: session.endpoint.url, active }, text)
            : Promise.resolve('defer'),
        () => Boolean(supportsSteer && turnKey && active()),
      )
    },
    forwardUpdates(next: (update: PreviewAgentUpdate) => void) {
      return (update: PreviewAgentUpdate) => {
        if (update.kind === 'runtime-state') {
          supportsSteer =
            update.snapshot.schemaVersion === 2 && update.snapshot.actions?.steer === true
          if (supportsSteer) handle?.ready()
        }
        if (active()) observe(update)
        next(update)
      }
    },
    stop() {
      observe.finish()
      handle?.stop()
    },
  }
}
