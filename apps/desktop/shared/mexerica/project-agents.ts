// Other Agents in a project's conversation (MEP-2961). Only main turns these into paths, and what
// the renderer or the server sends is checked, not trusted.
import type { ProjectHttpRequest } from '../../src/mexerica/projects/http-request.ts'

export type ProjectAgent = {
  sessionId: string
  name: string
  avatar?: string
  avatarBackground?: string
  provider?: string
  /** Added to the project, so it can be taken out here. */
  added: boolean
}

export type CitedAnswer = {
  messageId: string
  agentId: string
  sessionId: string
  state: 'running' | 'waiting' | 'failed'
}

export type CiteMessage = {
  messageId: string
  text: string
  agentIds: string[]
  /** The project's own Agent is cited too, and gets the message as usual. */
  alsoBot: boolean
  locale?: string
}

export type AgentsOperation =
  | { kind: 'projectAgents'; projectId: string }
  | { kind: 'addProjectAgent'; projectId: string; agentId: string }
  | { kind: 'removeProjectAgent'; projectId: string; agentId: string }
  | ({ kind: 'citeAgents'; projectId: string } & CiteMessage)
  | { kind: 'citedAnswers'; projectId: string }

const SEGMENT = /^[\w.:-]{1,128}$/u
const UUID = /^[a-f0-9-]{36}$/u
const KINDS = [
  'projectAgents',
  'addProjectAgent',
  'removeProjectAgent',
  'citeAgents',
  'citedAnswers',
]

export const isAgentsOperation = (
  op: { kind?: unknown } | null | undefined,
): op is AgentsOperation => KINDS.includes(op?.kind as string)

function segment(value: unknown): string {
  if (typeof value !== 'string' || !SEGMENT.test(value) || value === '..' || value === '.')
    throw new Error('Invalid id')

  return value
}

export function agentsRequest(teamId: string, op: AgentsOperation): ProjectHttpRequest {
  if (!UUID.test(op.projectId) && !/^[a-f0-9]{24}$/u.test(op.projectId))
    throw new Error('Invalid id')
  const project = `/teams/${encodeURIComponent(segment(teamId))}/mexerica-projects/${op.projectId}`

  switch (op.kind) {
    case 'projectAgents':
      return { method: 'GET', path: `${project}/agents` }
    case 'addProjectAgent':
      return { method: 'POST', path: `${project}/agents`, body: { agentId: segment(op.agentId) } }
    case 'removeProjectAgent':
      return {
        method: 'DELETE',
        path: `${project}/agents/${encodeURIComponent(segment(op.agentId))}`,
      }
    case 'citedAnswers':
      return { method: 'GET', path: `${project}/cited` }
    case 'citeAgents':
      return {
        method: 'POST',
        path: `${project}/cited`,
        body: {
          messageId: segment(op.messageId),
          text: op.text,
          agentIds: op.agentIds.map(segment),
          alsoBot: op.alsoBot,
          ...(op.locale ? { locale: op.locale } : {}),
        },
      }
  }
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')

export function parseProjectAgents(value: unknown): ProjectAgent[] {
  return (Array.isArray(value) ? value : []).flatMap((item: Partial<ProjectAgent>) =>
    SEGMENT.test(text(item?.sessionId))
      ? [
          {
            sessionId: item.sessionId!,
            name: text(item.name),
            added: item.added === true,
            ...(item.avatar ? { avatar: text(item.avatar) } : {}),
            ...(item.avatarBackground ? { avatarBackground: text(item.avatarBackground) } : {}),
            ...(item.provider ? { provider: text(item.provider) } : {}),
          },
        ]
      : [],
  )
}

export function parseCitedAnswers(value: unknown): CitedAnswer[] {
  const items = (value as { items?: unknown } | null)?.items

  return (Array.isArray(items) ? items : []).flatMap((item: Partial<CitedAnswer>) =>
    item?.state === 'running' || item?.state === 'waiting' || item?.state === 'failed'
      ? [
          {
            messageId: text(item.messageId),
            agentId: text(item.agentId),
            sessionId: text(item.sessionId),
            state: item.state,
          },
        ]
      : [],
  )
}
