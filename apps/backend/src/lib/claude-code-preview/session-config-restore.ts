// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isBot } from '@/lib/agent/db/read-state'
import { appendMcpServerNotices } from '@/lib/mcp/declaration-budget'
import { withMexericaAiModels } from '@/mexerica/ai-gateway-early'
import { appendPackCatalog } from '@/mexerica/bot-packs/prompt'
import { coordinationOnlyFor } from '@/mexerica/berga/full-access'
import { brandSystemPrompt } from '@/mexerica/model-brand'

import { previewSessionAccess } from './credentials-mcp'
import { sessionMeta } from './openab-acp-session'
import { runtimeProvider } from './runtime-provider'
import { storedPick } from './session-config-options'
import { workspaceDirectory } from './session-context'
import { RUNTIME_CWD } from './team-openab-runtime'

import type { AgentConversation } from '@/lib/agent/db'

/** Rebuild the same owner-scoped context used by a normal turn, without running one. */
export async function sessionConfigRestoreContext(
  conversation: AgentConversation,
  endpoint?: { external?: boolean; backendUrl?: string },
) {
  const { buildPreviewSystemPrompt } = await import('./preview-prompt')
  const teamId = conversation.teamId

  if (!teamId) throw new Error('A workspace is required to restore model settings')
  const provider = runtimeProvider(conversation.agentRuntime)
  const own = { actorUserId: conversation.userId, ownerUserId: conversation.userId }
  const access = await withMexericaAiModels(
    await previewSessionAccess(conversation.sessionId, teamId, own.actorUserId, own.ownerUserId, {
      runtimeId: conversation.runtimeId,
      external: endpoint?.external,
      backendUrl: endpoint?.backendUrl,
      parentSessionId: conversation.parentSessionId,
      sessionHomeEpoch: conversation.sessionHomeEpoch,
      bot: isBot(conversation),
      ...(coordinationOnlyFor(conversation) ? { coordinationOnly: true } : {}),
      agentRuntime: provider,
    }),
    { ...own, sessionId: conversation.sessionId },
  )
  const withNotices = appendMcpServerNotices(
    await buildPreviewSystemPrompt({
      provider,
      coordinationOnly: coordinationOnlyFor(conversation),
      runtimeId: conversation.runtimeId,
      userId: conversation.userId,
      teamId,
      sessionId: conversation.sessionId,
      conversation,
      locale: conversation.metadata?.locale ?? 'en',
      ...conversation.claudeCodePreviewContext,
    }).then(brandSystemPrompt),
    access.notices,
  )
  const systemPrompt = appendPackCatalog(withNotices, access.packCatalog)

  return {
    cwd: RUNTIME_CWD,
    mcpServers: access.mcpServers,
    ...sessionMeta(systemPrompt, {
      provider,
      env: access.runtimeEnv,
      defaults: storedPick(conversation.claudeCodePreview, provider),
      workingDirectory: workspaceDirectory(conversation, conversation.runtimeId),
    }),
  }
}
