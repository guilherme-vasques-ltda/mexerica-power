import { fail, ok } from '@/lib/mcp/protocol-rpc'

import {
  parseElicitationFormSchema,
  parseElicitationMessage,
  validateElicitationUrl,
} from './elicitation-schema'
import { buildPostBackHeaders, postUpstreamRpc } from './elicitation-sse-stream'

import type { SseInterceptContext } from './elicitation-sse-stream'
import type { ElicitationStore } from './elicitation-store'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function handleElicitationCreate(
  msg: Record<string, unknown>,
  ctx: SseInterceptContext,
  enqueueRaw: (text: string) => void,
): Promise<void> {
  const reqId = msg.id as string | number | null
  const postHeaders = buildPostBackHeaders(ctx.requestHeaders, ctx.upstream)
  const params = isRecord(msg.params) ? msg.params : null

  if (ctx.callId === undefined) {
    await postUpstreamRpc(
      ctx.fetchUpstream,
      ctx.server.url,
      postHeaders,
      fail(reqId, -32600, 'Elicitation is only permitted during an active MCP tool call.'),
    )

    return
  }
  if (!(await ctx.isInteractiveHumanTurn(ctx.agent, ctx.teamId))) {
    await postUpstreamRpc(
      ctx.fetchUpstream,
      ctx.server.url,
      postHeaders,
      fail(reqId, -32600, 'Elicitation is only permitted during an active interactive human turn.'),
    )

    return
  }
  const message = parseElicitationMessage(params?.message)

  if (!params || !message) {
    await postUpstreamRpc(
      ctx.fetchUpstream,
      ctx.server.url,
      postHeaders,
      fail(reqId, -32602, 'Invalid elicitation parameters: message is required.'),
    )

    return
  }
  const mode = params.mode === undefined ? 'form' : params.mode

  if (mode !== 'form' && mode !== 'url') {
    await postUpstreamRpc(
      ctx.fetchUpstream,
      ctx.server.url,
      postHeaders,
      fail(reqId, -32602, 'Unsupported elicitation mode.'),
    )

    return
  }
  const serverId = ctx.server._id.toHexString()
  let createdInput: Parameters<ElicitationStore['create']>[0]

  if (mode === 'form') {
    const parsed = parseElicitationFormSchema(params.requestedSchema)

    if (!parsed.ok) {
      await postUpstreamRpc(
        ctx.fetchUpstream,
        ctx.server.url,
        postHeaders,
        fail(reqId, parsed.code, parsed.message),
      )

      return
    }
    createdInput = {
      teamId: ctx.teamId,
      sessionId: ctx.agent.sessionId,
      actorUserId: ctx.agent.userId,
      conversationOwnerUserId: ctx.agent.conversationOwnerUserId ?? ctx.agent.userId,
      serverId,
      serverName: ctx.server.name,
      ...(ctx.toolName ? { toolName: ctx.toolName } : {}),
      mode: 'form',
      message,
      fields: parsed.schema.fields,
      ttlMs: ctx.elicitationTtlMs,
    }
  } else {
    const urlCheck = validateElicitationUrl(params.url)

    if (!urlCheck.ok) {
      await postUpstreamRpc(
        ctx.fetchUpstream,
        ctx.server.url,
        postHeaders,
        fail(reqId, urlCheck.code, urlCheck.message),
      )

      return
    }
    const remoteId =
      typeof params.elicitationId === 'string' && params.elicitationId.trim()
        ? params.elicitationId.trim().slice(0, 200)
        : undefined

    createdInput = {
      teamId: ctx.teamId,
      sessionId: ctx.agent.sessionId,
      actorUserId: ctx.agent.userId,
      conversationOwnerUserId: ctx.agent.conversationOwnerUserId ?? ctx.agent.userId,
      serverId,
      serverName: ctx.server.name,
      ...(ctx.toolName ? { toolName: ctx.toolName } : {}),
      mode: 'url',
      message,
      url: urlCheck.url,
      host: urlCheck.host,
      ...(remoteId ? { remoteElicitationId: remoteId } : {}),
      ttlMs: ctx.elicitationTtlMs,
    }
  }

  const record = await ctx.store.create(createdInput)
  const releasePause = ctx.pauseTurn({
    teamId: ctx.teamId,
    sessionId: ctx.agent.sessionId,
    userId: ctx.agent.userId,
    conversationOwnerUserId: ctx.agent.conversationOwnerUserId ?? ctx.agent.userId,
    elicitationId: record._id,
  })
  const beat = setInterval(() => enqueueRaw(': keep-alive\n\n'), ctx.keepAliveMs)
  const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(ctx.elicitationTtlMs)])

  try {
    const decision = await ctx.store.waitForDecision({
      teamId: ctx.teamId,
      sessionId: ctx.agent.sessionId,
      id: record._id,
      signal,
    })

    await postUpstreamRpc(
      ctx.fetchUpstream,
      ctx.server.url,
      postHeaders,
      ok(reqId, {
        action: decision.action,
        ...(decision.content ? { content: decision.content } : {}),
      }),
    )
    if (ctx.signal.aborted) {
      await postUpstreamRpc(ctx.fetchUpstream, ctx.server.url, postHeaders, {
        jsonrpc: '2.0',
        method: 'notifications/cancelled',
        params: { requestId: ctx.callId, reason: 'Turn cancelled by user' },
      })
    }
  } finally {
    clearInterval(beat)
    releasePause()
  }
}
