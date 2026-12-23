import { afterEach, expect, spyOn, test } from 'bun:test'
import { strToU8, zipSync } from 'fflate'

import { localRuntimeUrl } from '@/lib/agent/devices/local-runtime/address'
import { registry, sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import { runClaudeCodePreviewPrompt } from '@/lib/claude-code-preview/agent-chat-runtime'
import * as runtimeAttachments from '@/lib/claude-code-preview/runtime-attachments'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'
import { useSessionExecutionState } from '@/lib/test/doubles/session-execution-state'

import type { TeamPreviewClient } from '@/lib/claude-code-preview/team-openab-runtime'

const mac = { userId: 'owner', deviceId: 'mac', provider: 'claude-code' } as const
const endpoint = {
  url: localRuntimeUrl(mac, 'team'),
  authKey: 'transport-fixture',
  provider: 'claude-code' as const,
}
const noop = () => {}
const prompts: unknown[][] = []
const client = {
  loadSession: async () => ({ alive: true }),
  prompt: async (...args: unknown[]) => {
    prompts.push(args)

    return { stopReason: 'end_turn' }
  },
  onSessionUpdate: () => noop,
  onSessionPermission: () => noop,
  onClosed: () => noop,
  onRetired: () => noop,
} as unknown as TeamPreviewClient
const spies: { mockRestore: () => void }[] = []

useAgentDb({
  getConversationPreviewAttachment: async () => ({
    openabSessionId: 'session',
    runtimeUrl: endpoint.url,
  }),
  consumeConversationRetracted: async () => false,
  consumeConversationWorkLost: async () => false,
})
useDb({ db: () => ({ collection: () => ({ findOne: async () => null }) }) })
useSessionExecutionState({
  probeExecutionState: async () => ({ schemaVersion: 2, actions: { send: true } }),
})
afterEach(() => {
  for (const spy of spies.splice(0)) spy.mockRestore()
  sessionsByConversation.delete('team:conversation')
})

test.skipIf(process.platform !== 'linux')(
  'the Bot’s turn carries what is in an attached .zip',
  async () => {
    const body = zipSync({ 'a.txt': strToU8('conteudo do arquivo') }).slice()

    spies.push(
      spyOn(registry, 'acquire').mockResolvedValue(client),
      spyOn(runtimeAttachments, 'materializeRuntimeAttachments').mockResolvedValue([
        { type: 'resource_link', name: 'a.zip', uri: 'file:///tmp/a.zip' },
      ]),
      spyOn(globalThis, 'fetch').mockImplementation((async () => new Response(body)) as never),
    )
    await runClaudeCodePreviewPrompt({
      teamId: 'team',
      conversationId: 'conversation',
      userId: 'owner',
      conversationOwnerUserId: 'owner',
      locale: 'en-US',
      message: '',
      text: 'test',
      endpoint,
      attachments: [{ name: 'a.zip', url: 'https://store.example/signed', size: body.length }],
      runtime: { provider: 'claude-code', env: {} },
      signal: new AbortController().signal,
      onTextDelta: noop,
    })

    expect(JSON.stringify(prompts)).toContain('conteudo do arquivo')
  },
)
