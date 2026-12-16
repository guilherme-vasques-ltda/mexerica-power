import { shell } from 'electron'

import {
  elicitationIdOk,
  parseElicitationListResponse,
  parseExpandedPrompt,
  parseMcpPromptsResponse,
  validateHttpsUrl,
} from '../../src/mexerica/mcp-extras/contract.ts'
import { call } from '../atlas/client.ts'

const SESSION_RE = /^[^\s/?#\\]{1,200}$/u
const TEAM_RE = /^[a-f0-9]{24}$/iu
const SERVER_RE = /^[a-f0-9]{24}$/iu

function assertScope(sessionId: unknown, teamId: unknown): { session: string; team: string } {
  if (typeof sessionId !== 'string' || !SESSION_RE.test(sessionId)) throw new Error('Invalid chat')
  if (typeof teamId !== 'string' || !TEAM_RE.test(teamId)) throw new Error('Invalid team')

  return { session: encodeURIComponent(sessionId), team: encodeURIComponent(teamId) }
}

export async function openElicitationHttpsUrl(
  rawUrl: unknown,
  openFn: (href: string) => Promise<void> = (href) => shell.openExternal(href),
): Promise<void> {
  const checked = validateHttpsUrl(rawUrl)

  if (!checked.ok) {
    throw new Error(
      'Refused to open URL: only valid https:// URLs without credentials are allowed.',
    )
  }
  await openFn(checked.url)
}

export async function listMcpElicitations(sessionId: string, teamId: string) {
  const { session, team } = assertScope(sessionId, teamId)
  const route = `/agent/conversations/${session}/mcp-elicitations?teamId=${team}`

  return parseElicitationListResponse(await call('GET', route, undefined, { noRedirect: true }))
}

export async function respondMcpElicitation(
  sessionId: string,
  teamId: string,
  elicitationId: string,
  payload: unknown,
) {
  const { session, team } = assertScope(sessionId, teamId)

  if (!elicitationIdOk(elicitationId)) throw new Error('Invalid elicitation id')
  const route = `/agent/conversations/${session}/mcp-elicitations/${encodeURIComponent(elicitationId)}/respond?teamId=${team}`

  return (await call('POST', route, payload, {
    retry: false,
    noRedirect: true,
    timeoutMs: 30_000,
  })) as { ok: true; id: string; action: 'accept' | 'decline'; status: string }
}

export async function listMcpPrompts(sessionId: string, teamId: string) {
  const { session, team } = assertScope(sessionId, teamId)
  const route = `/agent/conversations/${session}/mcp-prompts?teamId=${team}`

  return parseMcpPromptsResponse(await call('GET', route, undefined, { noRedirect: true }))
}

export async function getMcpPrompt(
  sessionId: string,
  teamId: string,
  serverId: string,
  promptName: string,
  args: Record<string, string>,
) {
  const { session, team } = assertScope(sessionId, teamId)

  if (typeof serverId !== 'string' || !SERVER_RE.test(serverId))
    throw new Error('Invalid server id')
  if (typeof promptName !== 'string' || !promptName || promptName.length > 128) {
    throw new Error('Invalid prompt name')
  }
  const route = `/agent/conversations/${session}/mcp-prompts/${encodeURIComponent(serverId)}/${encodeURIComponent(promptName)}?teamId=${team}`
  const parsed = parseExpandedPrompt(
    await call(
      'POST',
      route,
      { arguments: args ?? {} },
      {
        retry: false,
        noRedirect: true,
        timeoutMs: 20_000,
      },
    ),
  )

  if (!parsed) throw new Error('Invalid MCP prompt response')

  return parsed
}

export const mcpExtrasChannels = {
  'mexerica:mcpElicitations': (_e: unknown, sessionId: string, teamId: string) =>
    listMcpElicitations(sessionId, teamId),
  'mexerica:respondMcpElicitation': (
    _e: unknown,
    sessionId: string,
    teamId: string,
    elicitationId: string,
    payload: unknown,
  ) => respondMcpElicitation(sessionId, teamId, elicitationId, payload),
  'mexerica:openElicitationUrl': (_e: unknown, url: string) => openElicitationHttpsUrl(url),
  'mexerica:mcpPrompts': (_e: unknown, sessionId: string, teamId: string) =>
    listMcpPrompts(sessionId, teamId),
  'mexerica:getMcpPrompt': (
    _e: unknown,
    sessionId: string,
    teamId: string,
    serverId: string,
    promptName: string,
    args: Record<string, string>,
  ) => getMcpPrompt(sessionId, teamId, serverId, promptName, args),
}
