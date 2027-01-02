import { randomUUID } from 'node:crypto'

import { toolError } from '@/lib/mcp/protocol'
import { auditLegacyMcpDispatch } from '@/mexerica/connection-policy-store'
import { parseMcpQueryArgs } from '@/mexerica/connector-query-tools'
import { cutCallResult } from '@/mexerica/mcp-cut-reply'
import { checkedResult } from '@/mexerica/outside-check/mcp-reply'
import { readCheck } from '@/mexerica/outside-check/wiring'

import { catalogCards } from './directed-card-http'
import { markCatalogExternalRead, publishMarkedOrdinaryResult } from './external-read'
import { withCatalogForward, withOrdinaryCatalogForward } from './forward-scope'
import { createOrdinaryPeer } from './ordinary-peer'
import { CutReplyError } from './ordinary-reply'
import { checkedOwnerCall } from './owner-call-state'
import { catalogPresentationStore } from './presentation-store'
import { toolRevision } from './registration'

import type { CheckedOwnerCall } from './owner-call-state'
import type { OwnerBoundTurn } from './runtime-catalog'

const notRun = () => toolError('The tool did not run.')

export type CatalogProxyRequest = (path: string, init: RequestInit) => Response | Promise<Response>

const sessionProxy: CatalogProxyRequest = async (path, init) => {
  const { agentSessions } = await import('@/routes/agent-sessions')

  return agentSessions.request(path, init)
}

export function ownerCatalogDispatch(
  audience: Parameters<OwnerBoundTurn['dispatch']>[0],
  request: Parameters<OwnerBoundTurn['dispatch']>[1],
  signInId: string,
  proxy = sessionProxy,
): ReturnType<OwnerBoundTurn['dispatch']> {
  const { actorId, sessionId, teamId, turnId } = audience
  let peer: ReturnType<typeof createOrdinaryPeer> | undefined

  async function post(serverId: string, headers: Headers, body: string) {
    headers.set('authorization', request.authorization)
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(12_000)])

    return proxy(`/${sessionId}/teams/${teamId}/mcp-servers/${serverId}`, {
      method: 'POST',
      signal,
      headers,
      body,
    })
  }

  function ordinaryPeer(serverId: string) {
    peer ??= createOrdinaryPeer((message, headers, approve) => {
      const body = JSON.stringify(message)
      const send = () => post(serverId, headers, body)

      return approve ? withOrdinaryCatalogForward(serverId, body, approve, send) : send()
    })

    return peer
  }

  async function current(target: CheckedOwnerCall['target'], verifyTool: boolean) {
    if (!(await request.live())) return
    const state = await checkedOwnerCall(audience, target)

    if (!state || state.policy.kind === 'query' || !verifyTool) return state
    try {
      const declared = await ordinaryPeer(target.serverId).listTool(target.tool)

      if (declared && toolRevision(declared) === target.toolVersion) return state
    } catch {
      return
    }
  }

  async function stillApproved(state: CheckedOwnerCall) {
    const latest = await current(state.target, false)

    return Boolean(
      latest &&
      latest.policyRevision === state.policyRevision &&
      latest.readRevision === state.readRevision &&
      latest.mode === state.mode &&
      !request.signal.aborted,
    )
  }

  return {
    live: (target) => current(target, true),
    async approve(card, stillCurrent) {
      const state = await current(card.target, false)

      if (!state) return
      if (!card.requiresHuman && state.mode === 'full' && !state.requiresHuman) return 'allow'
      const presentations = await catalogPresentationStore(request.live)
      const waitId = randomUUID()
      const proof = await presentations.issue(audience, waitId, card.binding)

      if (!proof || request.signal.aborted) return

      return catalogCards.present(
        { actorId, sessionId, teamId, signInId },
        {
          ...proof,
          waitId,
          server: card.server,
          tool: card.tool,
          arguments: card.arguments,
          afterRead: state.pluginRead || state.externalRead,
          externalRead: state.externalRead,
          ordinary: state.policy.kind !== 'query',
          ...(card.target.risk ? { risk: card.target.risk } : {}),
        },
        async (answer) => {
          const consumed = await presentations.consume(
            { audience, channel: 'chat-v1' },
            answer,
            card.binding,
          )

          if (consumed === 'allow' && !(await stillCurrent().catch(() => false))) return 'stale'

          return consumed
        },
        request.signal,
      ).result
    },
    async send(live, body) {
      const state = live as CheckedOwnerCall
      const { tool, serverId } = state.target
      const check = () => stillApproved(state)

      if (request.signal.aborted) return notRun()
      if (state.policy.kind !== 'query') {
        try {
          const upstream = ordinaryPeer(serverId)
          const result = await upstream.call(tool, body, async () => {
            if (!(await check())) return false
            if (state.policy.kind === 'legacy') auditLegacyMcpDispatch(state.pair)

            return true
          })

          const published = await publishMarkedOrdinaryResult(
            result,
            [...state.protectedValues, ...upstream.protectedValues()],
            async () => {
              if (!(await request.live())) return false
              await markCatalogExternalRead(audience, turnId)

              return request.live()
            },
          )

          return await checkedResult(published, readCheck({ sessionId, userId: actorId }))
        } catch (error) {
          if (error instanceof CutReplyError) return cutCallResult({ appName: 'MCP' }, 'en')

          return toolError('The remote MCP request failed.')
        }
      }
      const args = JSON.parse(body) as Record<string, unknown>

      if (JSON.stringify(parseMcpQueryArgs(state.policy.profile, tool, args)) !== body)
        return toolError('These arguments do not match the reviewed tool.')
      const response = await withCatalogForward({ serverId, check }, () =>
        post(
          serverId,
          new Headers({ 'content-type': 'application/json' }),
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name: tool, arguments: args },
          }),
        ),
      )

      if (!response.ok) return notRun()
      const answer = (await response.json()) as {
        result?: { content?: { type: 'text'; text: string }[]; isError?: boolean }
      }

      return answer.result?.content
        ? { content: answer.result.content, isError: answer.result.isError }
        : toolError('The tool did not return a result.')
    },
  }
}
