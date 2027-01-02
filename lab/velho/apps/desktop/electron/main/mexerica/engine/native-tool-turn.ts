import { isDeepStrictEqual } from 'node:util'

import type {
  NativeTool,
  ToolApproval,
  ToolDefinition,
  ToolDispatch,
  ToolKey,
  ToolTurnRef,
} from './tool-exchange-contract.ts'
import type { ToolExchange, ToolTurn } from './tool-exchange.ts'
import type { Turn } from './turn.ts'

type Authority = Readonly<{ team: string; credentialRevision: string; termsRevision: string }>
type NativeConnection = Readonly<{
  model: string
  baseUrl: string
  key: () => Promise<string | null>
}>
export type NativeToolAdapter = Readonly<{
  id: string
  revision: string
  peerVersion: unknown
  resume?: ToolTurnRef
  authority: () => Authority | null
  authorizeTool: (definition: ToolDefinition, key?: ToolKey) => boolean
  approval?: (call: ToolDispatch) => ToolApproval | undefined | Promise<ToolApproval | undefined>
  tools: readonly NativeTool[]
  run: (
    input: Readonly<{
      connection: NativeConnection
      exchange: ToolTurn
      request: Readonly<
        Pick<Turn, 'prompt' | 'systemPrompt' | 'text' | 'history' | 'postedText' | 'selectedVideo'>
      >
      signal: AbortSignal
      /** Told when the text it sent is all the model wrote before its output limit. */
      cut?: () => void
    }>,
  ) => Promise<void>
}>

/** Resolves to whether the model cut the reply at its output limit. */
export async function runNativeToolTurn(
  adapter: NativeToolAdapter,
  launch: Readonly<{
    ledger: ToolExchange
    account: string
    bindingRevision: string
    model: string
    baseUrl: string
    key: NativeConnection['key']
    signal: AbortSignal
    check: () => void
  }>,
  turn: Turn,
) {
  const observed = adapter.authority()

  if (!observed || (turn.access && observed.team !== turn.access.team))
    throw new Error('Tool exchange rejected')
  const authority = { ...observed }
  const current = () => {
    launch.check()

    return isDeepStrictEqual(authority, adapter.authority())
  }
  const exchange = launch.ledger.open(
    {
      peerVersion: adapter.peerVersion,
      scope: [
        launch.account,
        launch.bindingRevision,
        turn.conversation,
        turn.access?.chat ?? turn.conversation,
        turn.access?.instanceId ?? launch.account,
        launch.model,
        launch.baseUrl,
        authority.team,
        authority.credentialRevision,
        authority.termsRevision,
        adapter.id,
        adapter.revision,
      ],
      request: [turn.prompt, turn.systemPrompt],
      signal: launch.signal,
      current,
      authorize: adapter.authorizeTool,
      approval: adapter.approval,
      tools: adapter.tools,
    },
    adapter.resume,
  )

  let cut = false

  await adapter.run({
    connection: {
      model: launch.model,
      baseUrl: launch.baseUrl,
      key: async () => {
        if (!current()) return null
        const key = await launch.key()

        return current() ? key : null
      },
    },
    exchange,
    request: {
      prompt: turn.prompt,
      systemPrompt: turn.systemPrompt,
      text: turn.text,
      history: turn.history,
      postedText: turn.postedText,
      ...(turn.selectedVideo && { selectedVideo: turn.selectedVideo }),
    },
    signal: launch.signal,
    cut: () => {
      cut = true
    },
  })

  if (!current()) throw new Error('Tool exchange rejected')

  return cut
}
