import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import { sessionMeta, supportsRuntimeAuthority } from '@/lib/claude-code-preview/openab-acp-session'
import { AppError } from '@/lib/errors'
import { restrictedTurnRuntime } from '@/mexerica/whatsapp/wake-turn'

import type { PromptTurnArgs } from '@/lib/claude-code-preview/prompt-turn-args'
import type { OpenAbSessionRuntime } from '@/lib/claude-code-preview/openab-acp-session'

export const VOICE_PROFILE = 'mexerica-voice-turn.1'
const runtime: OpenAbSessionRuntime = { provider: 'claude-code', env: { MEXERICA_VOICE_TURN: '1' } }

export function voiceSessionUnavailable() {
  return new AppError(409, 'voice_engine_closed', 'This request was not run. Type it in the app.')
}

export type VoicePrompt = { text: string; history: string }

type Turn = Pick<
  PromptTurnArgs,
  | 'endpoint'
  | 'signal'
  | 'systemPrompt'
  | 'mcpServers'
  | 'onTextDelta'
  | 'onAgentUpdate'
  | 'onPermissionRequest'
  | 'onPromptAccepted'
  | 'beforePrompt'
> & { voice: VoicePrompt | null }

type Client = Pick<
  OpenAbAcpClient,
  'initialize' | 'createSession' | 'prompt' | 'cancel' | 'closeSession' | 'close'
>

export async function promptRestrictedVoice(
  turn: Turn,
  connect: (endpoint: Turn['endpoint']) => Promise<Client> = (endpoint) =>
    OpenAbAcpClient.connect(endpoint),
): Promise<{ stopReason: string; unsent?: true }> {
  if (!turn.voice || turn.endpoint.provider !== 'claude-code') throw voiceSessionUnavailable()
  // The gateway drops oversized session metadata rather than returning an error.
  if (Buffer.byteLength(JSON.stringify(sessionMeta(turn.systemPrompt, runtime))) > 32 * 1024)
    throw voiceSessionUnavailable()
  if (turn.signal.aborted) return { stopReason: 'cancelled', unsent: true }

  const client = await connect(turn.endpoint).catch(() => {
    throw voiceSessionUnavailable()
  })
  let sessionId: string | undefined
  const cancel = () => {
    if (sessionId) client.cancel(sessionId)
  }

  turn.signal.addEventListener('abort', cancel, { once: true })

  try {
    const initialized = await client.initialize().catch(() => {
      throw voiceSessionUnavailable()
    })

    if (
      !restrictedTurnRuntime(initialized, VOICE_PROFILE) ||
      !supportsRuntimeAuthority(initialized)
    )
      throw voiceSessionUnavailable()
    if (turn.signal.aborted) return { stopReason: 'cancelled', unsent: true }

    const tools = turn.mcpServers?.find((server) => server.name === 'nuphos-tools')
    const session = await client
      .createSession('/workspace', tools ? [tools] : [], turn.systemPrompt, runtime)
      .catch(() => {
        throw voiceSessionUnavailable()
      })

    sessionId = session.sessionId
    if (turn.signal.aborted) return { stopReason: 'cancelled', unsent: true }
    if (turn.beforePrompt && !(await turn.beforePrompt()))
      return { stopReason: 'cancelled', unsent: true }

    const result = await client.prompt(
      sessionId,
      turn.voice.text,
      turn.onTextDelta,
      turn.onAgentUpdate,
      turn.onPermissionRequest,
      turn.onPromptAccepted,
      undefined,
      [],
      turn.voice.history,
    )

    return { stopReason: typeof result.stopReason === 'string' ? result.stopReason : 'end_turn' }
  } finally {
    turn.signal.removeEventListener('abort', cancel)
    try {
      if (sessionId) await client.closeSession(sessionId).catch(() => {})
    } finally {
      client.close()
    }
  }
}
