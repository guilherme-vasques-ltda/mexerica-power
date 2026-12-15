import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import {
  READ_ONLY_TURN_ENV,
  readOnlyPermission,
  readOnlyRuntimeSupported,
  readOnlyRuntimeUnsupported,
} from '@/mexerica/trigger-read-only'

import { OpenAbAcpClient } from './openab-acp-client'
import { redactedPromptUpdates } from './redacted-prompt-updates'
import { RUNTIME_CWD } from './team-openab-runtime'

import type { AcpHttpMcpServer, PreviewAgentUpdate } from './openab-acp-client'
import type { PreviewTextMetadata } from './preview-agent-update'
import type { TeamRuntimeEndpoint } from './team-openab-runtime'

type Prompt = {
  endpoint: TeamRuntimeEndpoint
  conversationId: string
  mcpServers: AcpHttpMcpServer[]
  systemPrompt?: string
  lead: string
  text: string
  signal: AbortSignal
  onTextDelta: (text: string, metadata?: PreviewTextMetadata) => void
  onAgentUpdate: (update: PreviewAgentUpdate) => void
  onAccepted: () => void
}

/** A separate ACP connection and ephemeral provider session carry no prior turn's state. */
export async function runReadOnlyTriggerPrompt(
  args: Prompt,
): Promise<{ stopReason: string; unsent?: true }> {
  const provider = args.endpoint.provider ?? 'claude-code'

  if (provider !== 'claude-code') throw readOnlyRuntimeUnsupported(args.conversationId, provider)
  if (args.signal.aborted) return { stopReason: 'cancelled', unsent: true }
  const client = await OpenAbAcpClient.connect(args.endpoint)
  let isolatedId: string | undefined
  const cancel = () => {
    if (isolatedId) client.cancel(isolatedId)
    client.close()
  }

  args.signal.addEventListener('abort', cancel, { once: true })
  try {
    if (args.signal.aborted) return { stopReason: 'cancelled', unsent: true }
    if (!readOnlyRuntimeSupported(provider, await client.initialize()))
      throw readOnlyRuntimeUnsupported(args.conversationId, provider)

    const session = await client.createSession(RUNTIME_CWD, args.mcpServers, args.systemPrompt, {
      provider,
      env: { [READ_ONLY_TURN_ENV]: '1' },
    })

    isolatedId = session.sessionId
    if (args.signal.aborted) return { stopReason: 'cancelled', unsent: true }
    const output = redactedPromptUpdates(args.onTextDelta, args.onAgentUpdate, {
      conversationId: args.conversationId,
      provider,
      runtimeId: args.endpoint.runtimeId,
    })
    const result = await client
      .prompt(
        isolatedId,
        `Trigger input:\n${args.text}`,
        output.onTextDelta,
        output.onAgentUpdate,
        readOnlyPermission,
        args.onAccepted,
        undefined,
        [],
        args.lead,
      )
      .finally(output.flush)

    if (typeof result.stopReason !== 'string')
      throw new AppError(
        502,
        'trigger_read_only_prompt_failed',
        'The read-only runtime did not report a turn result.',
      )

    return { stopReason: result.stopReason }
  } finally {
    args.signal.removeEventListener('abort', cancel)
    if (isolatedId && !args.signal.aborted)
      await client.closeSession(isolatedId).catch((error: unknown) => {
        logError('agent.trigger.read_only_session_close_failed', error, {
          session_id: args.conversationId,
        })
      })
    client.close()
  }
}
