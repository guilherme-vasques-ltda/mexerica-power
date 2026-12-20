import { unavailable } from './bindings.ts'
import { nativeProvider, nativeProviderAdapter } from './native-provider-selection.ts'
import {
  nativeTranscriptBytes,
  nativeTranscriptScope,
  transcriptNext,
} from './native-transcript.ts'

import type { ProviderProtocol } from '../compatible-provider-bridge.ts'
import type { Binding, bindingSession } from './bindings.ts'
import type { NativeProviderSource } from './native-provider-selection.ts'
import type { NativeToolAdapter } from './native-tool-turn.ts'
import type { NativeTranscript } from './native-transcript.ts'
import type { Identity } from './profile.ts'
import type { EngineTool, Turn } from './turn.ts'

export type NativeReady = {
  binding: Binding & { revision: string }
  connection: {
    model: string
    baseUrl: string
    protocol: ProviderProtocol
    key: () => Promise<string | null>
  }
  identity: Identity
  session: ReturnType<typeof bindingSession>
  check: () => void
  tools: readonly EngineTool[]
}

export async function runNativeConversation<T>(
  id: string,
  turn: Turn,
  ready: NativeReady,
  source: NativeProviderSource | undefined,
  run: (request: Turn, adapter?: NativeToolAdapter) => Promise<T>,
  selectedVideo = false,
) {
  const { conversation, access } = turn
  const { binding, connection, identity, session, check } = ready
  const { nativeTurns, active, histories } = session
  const previous = nativeTurns.get(conversation)
  const native = previous?.mode === 'native' || previous?.mode === 'blocked'

  if (
    (turn.attachments && !selectedVideo) ||
    !source ||
    !access ||
    !nativeProvider(source, { id, connection })
  ) {
    if (native) throw unavailable()

    return run(turn)
  }
  if (active.has(conversation) || previous?.mode === 'blocked') throw unavailable()
  const tools = turn.tools ?? ready.tools
  const scope = nativeTranscriptScope(
    binding.revision,
    connection.model,
    connection.baseUrl,
    turn,
    tools,
  )
  const compatible = previous?.mode === 'compatible' && previous.scope === scope
  const unsafe = previous
    ? !native && !compatible
    : histories.has(JSON.stringify([binding.revision, conversation]))
  const messages = previous?.messages ?? []
  const text: string[] = []
  let bytes = 0
  let dispatched = false
  const request = {
    ...turn,
    access,
    text: (part: string) => {
      bytes += Buffer.byteLength(part)
      if (bytes <= nativeTranscriptBytes) text.push(part)
      turn.text(part)
    },
    history: messages,
    ...(selectedVideo && {
      selectedVideoDispatched: () => {
        dispatched = true
      },
    }),
  }

  if (native && previous.scope !== scope) throw unavailable()
  const allowed =
    !unsafe &&
    source.observe &&
    access.instanceId === id &&
    turn.revision === binding.revision &&
    binding.kind === undefined
  const selected = allowed
    ? await nativeProviderAdapter(source, {
        id,
        identity,
        revision: binding.revision,
        connection,
        turn: request,
        tools: selectedVideo ? [] : tools,
        check,
      })
    : undefined

  if (nativeTurns.get(conversation) !== previous || active.has(conversation)) throw unavailable()
  if (!selected && native) throw unavailable()
  const grant = selected?.authority()
  const authority =
    selected && grant ? JSON.stringify([selected.id, selected.revision, grant]) : undefined

  if ((selected && !authority) || (native && previous.authority !== authority)) throw unavailable()
  const tracking: NativeTranscript = { scope, mode: selected ? 'blocked' : 'unsafe', messages: [] }

  nativeTurns.set(conversation, tracking)
  let result: T

  try {
    result = await run(request, selected)
  } catch (error) {
    if (selectedVideo && !dispatched && nativeTurns.get(conversation) === tracking) {
      if (previous) nativeTurns.set(conversation, previous)
      else nativeTurns.delete(conversation)
    }
    throw error
  }

  if (nativeTurns.get(conversation) !== tracking) return result
  const posted = request.postedText?.()
  const assistant = posted?.length ? posted.join('\n') : text.join('')
  const next =
    unsafe || (!posted?.length && bytes > nativeTranscriptBytes)
      ? undefined
      : transcriptNext(messages, request.prompt, assistant)
  const mode = selected ? 'native' : 'compatible'

  nativeTurns.set(conversation, {
    ...tracking,
    mode: next ? mode : tracking.mode,
    messages: next ?? [],
    authority,
  })

  return result
}
