import { randomUUID } from 'node:crypto'

import { toolError } from '@/lib/mcp/protocol'
import { auditLegacyMcpDispatch } from '@/mexerica/connection-policy-store'
import { outsideOutputBlocks } from '@/mexerica/outside-content'
import { parseMcpQueryArgs } from '@/mexerica/connector-query-tools'
import { checkedResult } from '@/mexerica/outside-check/mcp-reply'
import { MODEL_CHECK_WARNING, warningBlock } from '@/mexerica/outside-check/warning'
import { readCheck } from '@/mexerica/outside-check/wiring'

import { catalogCards } from './directed-card-http'
import { markCatalogExternalRead, publishMarkedOrdinaryResult } from './external-read'
import { withCatalogForward, withOrdinaryCatalogForward } from './forward-scope'
import { createOrdinaryPeer } from './ordinary-peer'
import { checkedOwnerCall } from './owner-call-state'
import { catalogPresentationStore } from './presentation-store'
import { toolRevision } from './registration'

import type { CheckedOwnerCall } from './owner-call-state'
import type { CachedResult } from './result-cache'
import type { OwnerBoundTurn } from './runtime-catalog'
import type { ToolResult } from '@/lib/mcp/protocol'

const unavailable = () => toolError('This saved result is unavailable for this turn.')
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
  const checker = () => readCheck({ sessionId, userId: actorId })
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

  async function markRead() {
    if (!(await request.live())) return false
    await markCatalogExternalRead(audience, turnId)

    return request.live()
  }

  async function checkedView(view: ToolResult, keepWarning: boolean) {
    const marked = { ...view, content: [...outsideOutputBlocks(), ...view.content] }
    const checked = await checkedResult(marked, checker())

    return checked === marked && keepWarning
      ? { ...checked, content: [warningBlock(), ...checked.content] }
      : checked
  }

  async function allowsResult(source: CachedResult['source']) {
    const state = await current(source.target, false)

    return state && state.policyRevision === source.policyRevision && (await request.live())
  }

  return {
    async readResult(source, view, warning) {
      if (!(await allowsResult(source))) return unavailable()
      if (view.isError) return view
      if (!(await markRead().catch(() => false))) return unavailable()
      const checked = await checkedView(view, warning)

      return (await allowsResult(source)) ? checked : unavailable()
    },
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
    async send(live, body, retain) {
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
            markRead,
          )

          const checked = await checkedResult(published, checker())

          if (!retain || checked.isError) return checked
          if (!(await allowsResult(state))) return unavailable()
          const { reference, view } = retain(checked, state)
          const [first] = checked.content
          const warning = first?.type === 'text' && first.text === MODEL_CHECK_WARNING

          if (!view) {
            const text = reference
              ? `The remote tool completed. Correct the list view using resultRef ${reference} to read this response locally.`
              : 'The remote tool completed. A local list view is unavailable for this response.'
            const content = [...checked.content]

            content.splice(warning ? 1 : 0, 0, { type: 'text', text })

            return { ...checked, content }
          }
          const projection = await checkedView(view, warning)

          return (await allowsResult(state)) ? projection : unavailable()
        } catch {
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
