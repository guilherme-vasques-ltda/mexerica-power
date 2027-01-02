// Delivers UI frames from MCP tool handlers into a conversation's active run.
// The pod's MCP call can land on any backend replica while the run (and its
// SSE stream) lives on one: a local run is appended directly, anything else is
// published on a Redis channel the hosting replica subscribes to for the
// duration of the preview turn.
import { getSubscriber, redisEnabled, withRedis } from '@/lib/redis'

import { logNonStringToolError } from './non-string-tool-error'

import type { PublishPreviewFrame } from './preview-tool-context'
import type { AgentRun } from '@/routes/agent/types'

export type RunHost = {
  findLocalRun(userId: string, sessionId: string): AgentRun | null
  appendFrame(run: AgentRun, sseFrame: string): void
  /** The session's active run on any replica. */
  findActiveStreamId?(userId: string, sessionId: string): Promise<string | null>
}

export type PreviewFrameConsumer = (frame: Record<string, unknown>) => boolean

// The run modules sit in a routes/agent import cycle that only resolves when
// entered from the routes side; loading them lazily keeps this lib-side entry
// point out of it.
async function defaultRunHost(): Promise<RunHost> {
  const [frames, registry, runStore] = await Promise.all([
    import('@/routes/agent/run-frames'),
    import('@/routes/agent/run-registry'),
    import('@/lib/agent/run-store'),
  ])

  return {
    findLocalRun(userId, sessionId) {
      let latest: AgentRun | null = null

      for (const run of registry.agentRuns.values()) {
        if (run.userId !== userId || run.sessionId !== sessionId || run.done) continue
        if (!latest || run.createdAt > latest.createdAt) latest = run
      }

      return latest
    },
    appendFrame: frames.appendAgentRunFrame,
    async findActiveStreamId(userId, sessionId) {
      return (await runStore.getActiveAgentRunForSession(userId, sessionId))?.streamId ?? null
    },
  }
}

export function previewFrameChannel(userId: string, sessionId: string): string {
  return `atlas:preview-frames:${userId}:${sessionId}`
}

export function createPreviewFrameBridge(host: () => Promise<RunHost>) {
  const bindings = new Map<string, { current: () => AgentRun; consume?: PreviewFrameConsumer }>()
  const publishPreviewFrame: PublishPreviewFrame = async (ctx, frame, executionId) => {
    const runs = await host()
    const runOwnerUserId = ctx.conversationOwnerUserId ?? ctx.userId
    const channel = previewFrameChannel(runOwnerUserId, ctx.sessionId)
    const binding = bindings.get(channel)
    const run = runs.findLocalRun(runOwnerUserId, ctx.sessionId) ?? binding?.current()

    if (run) {
      if (executionId && run.executionId !== executionId) return
      logNonStringToolError(frame, 'tool-handler')
      if (binding?.current() === run && binding.consume?.(frame)) return
      if (!run.done) runs.appendFrame(run, `data: ${JSON.stringify(frame)}\n\n`)

      return
    }
    const message = executionId ? { previewExecutionId: executionId, frame } : frame

    await withRedis((client) => client.publish(channel, JSON.stringify(message)))
  }

  /** The stream of the run a tool call belongs to: the client that started it owns the call. */
  const previewRunStreamId = async (
    ctx: Parameters<PublishPreviewFrame>[0],
  ): Promise<string | undefined> => {
    const runs = await host()
    const runOwnerUserId = ctx.conversationOwnerUserId ?? ctx.userId
    const local = runs.findLocalRun(runOwnerUserId, ctx.sessionId)

    if (local) return local.streamId
    const remote = await runs.findActiveStreamId?.(runOwnerUserId, ctx.sessionId).catch(() => null)

    return remote ?? undefined
  }

  /**
   * Subscribe the replica hosting the turn, including while its current stream is parked.
   * Returns the unsubscribe; call it when the turn ends.
   */
  const bindPreviewRunFrameBridge = (
    current: () => AgentRun,
    userId: string,
    sessionId: string,
    consume?: PreviewFrameConsumer,
  ) => {
    const channel = previewFrameChannel(userId, sessionId)
    const binding = { current, consume }
    const clear = () => bindings.get(channel) === binding && bindings.delete(channel)

    bindings.set(channel, binding)
    if (!redisEnabled()) return clear
    const subscriber = getSubscriber()
    const onMessage = (incoming: string, message: string) => {
      if (incoming !== channel) return
      void host().then((runs) => {
        if (bindings.get(channel) !== binding) return
        const run = current()

        let serialized = message

        try {
          const received = JSON.parse(message) as Record<string, unknown>
          const scoped = typeof received.previewExecutionId === 'string'

          if (scoped && received.previewExecutionId !== run.executionId) return
          const frame = scoped ? (received.frame as Record<string, unknown>) : received

          logNonStringToolError(frame, 'relayed')
          if (consume?.(frame)) return
          if (scoped) serialized = JSON.stringify(frame)
        } catch {
          // An unparseable payload is still appended; the SSE parser decides what to do with it.
        }
        if (!run.done) runs.appendFrame(run, `data: ${serialized}\n\n`)
      })
    }

    subscriber.on('message', onMessage)
    void subscriber.subscribe(channel).catch(() => {
      // Only cross-replica frames are lost without the subscription; the turn is unaffected.
    })

    return () => {
      subscriber.off('message', onMessage)
      if (clear()) void subscriber.unsubscribe(channel).catch(() => {})
    }
  }

  return { publishPreviewFrame, previewRunStreamId, bindPreviewRunFrameBridge }
}

export const { publishPreviewFrame, previewRunStreamId, bindPreviewRunFrameBridge } =
  createPreviewFrameBridge(defaultRunHost)
