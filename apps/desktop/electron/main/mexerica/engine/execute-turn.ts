import { claimToolCall, isManaged, unavailable } from './bindings.ts'
import { runNativeToolTurn } from './native-tool-turn.ts'
import { checkedTools } from './policy.ts'
import { attachmentError } from './responses-attachment-bytes.ts'
import { runTurn } from './turn.ts'
import { turnHistory } from './responses-history.ts'

import type { ProviderProtocol } from '../compatible-provider-bridge.ts'
import type { Binding, bindingSession } from './bindings.ts'
import type { NativeToolAdapter } from './native-tool-turn.ts'
import type { OriginalPdfEngine } from './original-pdf-engine.ts'
import type { Identity } from './profile.ts'
import type { ResponsesAttachmentHost } from './responses-attachment-host.ts'
import type { EngineTool, Turn } from './turn.ts'

type Ready = {
  account: string
  identity: Identity
  home: string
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
type Hooks = {
  adapter?: NativeToolAdapter
  responsesAttachments?: ResponsesAttachmentHost
  originalPdf?: OriginalPdfEngine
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
  try {
    current()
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

      return { coverage, usage: undefined }
    }
    if (adapter) {
      if (turn.attachments || isManaged(binding)) throw unavailable()
      await runNativeToolTurn(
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

      return { coverage: undefined, usage: undefined }
    }
    const plan = await turn.preparePlan?.(signal)

    current()
    const workerTurn = { ...turn, ...plan }
    const allowedTools = workerTurn.tools
      ? checkedTools(workerTurn.tools, Boolean(workerTurn.planLedger))
      : tools
    const history = turnHistory(ready, workerTurn, allowedTools)
    const reply = await runSelectedTurn(
      hooks.responsesAttachments,
      ready,
      {
        protocol: connection.protocol,
        model: connection.model,
        home,
        bytes,
        signal,
        monitorAccount: hooks.monitorAccount(),
        key,
        tools: allowedTools,
        ...history.launch,
        claimToolCall: (callId) => claimToolCall(session.toolCalls, history.id, callId),
        check: current,
      },
      workerTurn,
    )

    current()
    session.tokens += reply.tokens

    return { coverage: reply.coverage, usage: history.finish(reply) }
  } finally {
    session.active.delete(slot)
    controller.abort()
  }
}
