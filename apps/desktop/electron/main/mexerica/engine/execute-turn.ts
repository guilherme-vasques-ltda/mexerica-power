import { claimToolCall, isManaged, unavailable } from './bindings.ts'
import { runNativeToolTurn } from './native-tool-turn.ts'
import { checkedTools } from './policy.ts'
import { runSelectedTurn } from './responses-attachment-host.ts'
import { turnHistory } from './responses-history.ts'

import type { ProviderProtocol } from '../compatible-provider-bridge.ts'
import type { Binding, bindingSession } from './bindings.ts'
import type { NativeToolAdapter } from './native-tool-turn.ts'
import type { ResponsesAttachmentHost } from './responses-attachment-host.ts'
import type { EngineTool, Turn } from './turn.ts'

type Ready = {
  account: string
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
  currentBinding: () => Promise<{ revision: string }>
  monitorAccount: () => AbortSignal | undefined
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
    const allowedTools = turn.tools ? checkedTools(turn.tools) : tools
    const history = turnHistory(ready, turn, allowedTools)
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
      turn,
    )

    current()
    session.tokens += reply.tokens

    return { coverage: reply.coverage, usage: history.finish(reply) }
  } finally {
    session.active.delete(slot)
    controller.abort()
  }
}
