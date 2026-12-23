import {
  readSummarySettings,
  summaryPreparationCycle,
  summaryScope,
} from './background-summary-settings.ts'
import { claimToolCall, isManaged, unavailable } from './bindings.ts'
import { runNativeToolTurn } from './native-tool-turn.ts'
import { replyCut } from './reply-cut.ts'
import { checkedTools } from './policy.ts'
import { publicSearch, turnPublicSearch } from './public-search.ts'
import { attachmentError } from './responses-attachment-bytes.ts'
import { turnHistory } from './responses-history.ts'
import { executeSelectedVideo } from './selected-video-turn.ts'
import { runTurn } from './turn.ts'

import type { ProviderProtocol } from '../compatible-provider-bridge.ts'
import type { Binding, bindingSession } from './bindings.ts'
import type { NativeProviderSource } from './native-provider-selection.ts'
import type { NativeToolAdapter } from './native-tool-turn.ts'
import type { OriginalPdfEngine } from './original-pdf-engine.ts'
import type { Identity } from './profile.ts'
import type { ResponsesAttachmentHost } from './responses-attachment-host.ts'
import type { ReturnPoints } from './return-point.ts'
import type { EngineTool, Turn } from './turn.ts'

export type Ready = {
  account: string
  identity: Identity
  home: string
  folder: string
  bytes: Buffer
  connection: {
    protocol: ProviderProtocol
    model: string
    baseUrl: string
    key: () => Promise<string | null>
  }
  binding: Binding & { revision: string }
  check: () => void
  session: ReturnType<typeof bindingSession>
  tools: readonly EngineTool[]
}
export type Hooks = {
  adapter?: NativeToolAdapter
  responsesAttachments?: ResponsesAttachmentHost
  originalPdf?: OriginalPdfEngine
  nativeProviders?: NativeProviderSource
  returnPoints?: ReturnPoints
  currentBinding: () => Promise<{ revision: string }>
  monitorAccount: () => AbortSignal | undefined
}

async function runSelectedTurn(
  host: ResponsesAttachmentHost | undefined,
  profile: Ready,
  context: Parameters<typeof runTurn>[0],
  turn: Turn,
) {
  if (turn.attachments) {
    if (!host) throw attachmentError('unsupported')

    return host.run(profile, turn, context)
  }

  return { ...(await runTurn(context, profile.connection.baseUrl, turn)), coverage: undefined }
}

export async function executeTurn(ready: Ready, turn: Turn, hooks: Hooks) {
  const { account, home, bytes, connection, binding, check, session, tools } = ready
  const { adapter } = hooks
  const slot = turn.revision ? turn.conversation : ''

  if (session.active.has(slot)) throw unavailable()
  const controller = new AbortController()
  const signals = [controller.signal]

  if (turn.signal) signals.push(turn.signal)
  if (turn.grant) signals.push(turn.grant.signal)
  const signal = AbortSignal.any(signals)
  const accountSignal = hooks.monitorAccount()
  const current = () => {
    signal.throwIfAborted()
    check()
  }
  const key = async () => {
    current()
    const saved = await hooks.currentBinding()

    current()
    if (saved.revision !== binding.revision) return null
    const value = await connection.key()

    current()

    return value
  }

  session.active.set(slot, controller)
  const place = {
    folder: ready.folder,
    revision: binding.revision,
    conversation: turn.conversation,
  }

  try {
    current()
    hooks.returnPoints?.drop(place)
    if (turn.attachments && hooks.responsesAttachments?.isVideo(turn.attachments))
      return await executeSelectedVideo(ready, turn, hooks, { signal, check: current, key })
    const search = turnPublicSearch(turn, ready.identity)

    if (search) {
      if (
        search.blocked ||
        adapter ||
        binding.kind !== undefined ||
        connection.protocol !== 'anthropic-messages' ||
        connection.baseUrl !== 'https://api.anthropic.com/v1' ||
        turn.model !== connection.model
      )
        throw unavailable()
      const post = turn.tools?.find(({ name }) => name === 'channel_post')

      if (!post) throw unavailable()
      const selected = {
        model: connection.model,
        revision: binding.revision,
      }
      const result = await publicSearch({
        ...search,
        ...selected,
        key,
        signal,
        check: current,
        claim: () => search.claim(selected, signal),
      })
      const receipt: unknown = JSON.parse(
        await post.run({ channelId: result.channel, text: result.markdown }, signal),
      )

      if (
        !receipt ||
        typeof receipt !== 'object' ||
        !('posted' in receipt) ||
        receipt.posted !== true
      )
        throw unavailable()

      return { coverage: undefined, usage: undefined, cut: false }
    }
    if (adapter || turn.attachments) session.summaries.cancel(turn.conversation, true)
    if (
      !adapter &&
      turn.attachments &&
      hooks.originalPdf &&
      hooks.responsesAttachments?.isOriginal(turn.attachments)
    ) {
      const coverage = await hooks.responsesAttachments.runOriginal(
        hooks.originalPdf,
        ready,
        turn,
        {
          signal,
          check: current,
          key,
        },
      )

      return { coverage, usage: undefined, cut: false }
    }
    if (adapter) {
      if (turn.attachments || isManaged(binding)) throw unavailable()
      const cut = await runNativeToolTurn(
        adapter,
        {
          ledger: session.exchanges,
          account,
          bindingRevision: binding.revision,
          model: connection.model,
          baseUrl: connection.baseUrl,
          key,
          signal,
          check: current,
        },
        turn,
      )

      return { coverage: undefined, usage: undefined, cut }
    }
    const plan = await turn.preparePlan?.(signal)

    current()
    const workerTurn = { ...turn, ...plan }
    const allowedTools = workerTurn.tools
      ? checkedTools(workerTurn.tools, Boolean(workerTurn.planLedger))
      : tools
    const history = turnHistory(ready, workerTurn, allowedTools)
    const { access, conversation } = turn
    const scope =
      accountSignal &&
      access?.sessionEpoch &&
      connection.protocol === 'openai-responses' &&
      (binding.kind === undefined || binding.kind === 'card') &&
      !turn.attachments
        ? {
            team: access.team,
            chat: access.chat,
            model: connection.model,
            revision: binding.revision,
          }
        : undefined
    const background =
      scope && accountSignal
        ? session.summaries.turn(
            conversation,
            JSON.stringify([summaryScope(scope), access!.sessionEpoch]),
            readSummarySettings(ready.folder, scope),
            connection.model,
            async () => {
              accountSignal.throwIfAborted()
              check()
              const saved = await hooks.currentBinding()

              if (saved.revision !== binding.revision) return null
              const value = await connection.key()

              check()
              accountSignal.throwIfAborted()

              return value
            },
            accountSignal,
            summaryPreparationCycle(ready.folder, scope),
          )
        : undefined
    const reply = await runSelectedTurn(
      hooks.responsesAttachments,
      ready,
      {
        protocol: connection.protocol,
        model: connection.model,
        home,
        bytes,
        signal,
        monitorAccount: accountSignal,
        key,
        tools: allowedTools,
        ...history.launch,
        ...(background &&
          history.launch.responses && {
            responses: {
              ...history.launch.responses,
              prepared: background.prepared,
              prepareSummary: background.prepareSummary,
            },
          }),
        claimToolCall: (callId) => claimToolCall(session.toolCalls, history.id, callId),
        check: current,
      },
      workerTurn,
    )

    current()
    session.tokens += reply.tokens
    const usage = history.finish(reply)

    background?.finish(reply.preparation)
    const finished = session.histories.get(history.id)
    // An OpenAI history starts over when the Bot's instructions change, and a provider's own
    // tools keep a transcript apart: both come back from the server's copy of the chat instead.
    const exact = Array.isArray(finished) && !session.nativeTurns.has(turn.conversation)

    if (access && exact && !turn.attachments)
      hooks.returnPoints?.save(
        { ...place, account, scope: JSON.stringify([access.team, access.chat]) },
        { history: finished, toolCalls: [...(session.toolCalls.get(history.id) ?? [])] },
      )

    return { coverage: reply.coverage, usage, cut: replyCut(reply.history) }
  } catch (error) {
    session.summaries.cancel(turn.conversation, true)
    throw error
  } finally {
    session.active.delete(slot)
    controller.abort()
  }
}
