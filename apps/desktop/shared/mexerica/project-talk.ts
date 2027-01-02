// The conversation of a shared project (MEP-2716). Only main turns these into paths, and what the
// server sends is checked, not trusted.
import type { ProjectHttpRequest } from '../../src/mexerica/projects/http-request.ts'

/** The project's own Agent, which each person has a private seat of. */
export const PROJECT_SEAT = 'project'

const RUN_STATES = ['running', 'done', 'failed', 'no_ai', 'no_computer', 'unsupported_ai'] as const

export type TalkRunState = (typeof RUN_STATES)[number]

export type TalkMessage = {
  id: string
  /** Who wrote it; for a reply, the person whose AI answered. */
  userId: string
  name: string
  text: string
  agentId?: string
  agentName?: string
  /** The message an answer answers. */
  replyTo?: string
  createdAt: string
}

export type TalkRun = { messageId: string; agentId: string; state: TalkRunState }

export type Talk = {
  messages: TalkMessage[]
  runs: TalkRun[]
  guidance: { at: string; what: 'instructions' | 'rules'; name: string } | null
  joined: { at: string; name: string }[]
  /** When the project was opened to the whole team. */
  opened: string | null
  /** The person's own Agents already asked in this conversation. */
  cited: string[]
}

export type TalkSend = { messageId: string; text: string; agentIds: string[] }

export type TalkOperation =
  | { kind: 'projectTalk'; projectId: string }
  | ({ kind: 'askProjectTalk'; projectId: string; noFiles?: boolean } & TalkSend)

export const isTalkOperation = (op: { kind?: unknown } | null | undefined): op is TalkOperation =>
  op?.kind === 'projectTalk' || op?.kind === 'askProjectTalk'

const SEGMENT = /^[\w.:-]{1,128}$/u
const PROJECT = /^(?:[a-f0-9-]{36}|[a-f0-9]{24})$/u
const MESSAGE = /^[\w-]{1,64}$/u

function checked(value: unknown, shape: RegExp): string {
  if (typeof value !== 'string' || !shape.test(value) || value === '..' || value === '.')
    throw new Error('Invalid id')

  return value
}

export function talkRequest(teamId: string, op: TalkOperation): ProjectHttpRequest {
  const team = encodeURIComponent(checked(teamId, SEGMENT))
  const path = `/teams/${team}/mexerica-projects/${checked(op.projectId, PROJECT)}/talk`

  if (op.kind === 'projectTalk') return { method: 'GET', path }

  return {
    method: 'POST',
    path,
    body: {
      messageId: checked(op.messageId, MESSAGE),
      text: op.text,
      agentIds: op.agentIds.map((id) => checked(id, SEGMENT)),
      // Sent only when true, so that a server one version behind still takes the message.
      ...(op.noFiles ? { noFiles: true } : {}),
    },
  }
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const list = (value: unknown) => (Array.isArray(value) ? value : []) as Record<string, unknown>[]

export function parseTalk(value: unknown): Talk {
  const answer = (value ?? {}) as Record<string, unknown>
  const guidance = answer.guidance as Record<string, unknown> | null | undefined
  const by = guidance?.by as { name?: unknown } | undefined

  return {
    messages: list(answer.messages).flatMap((item) =>
      item && text(item.id)
        ? [
            {
              id: text(item.id),
              userId: text(item.userId),
              name: text(item.name),
              text: text(item.text),
              createdAt: text(item.createdAt),
              ...(item.agentId
                ? {
                    agentId: text(item.agentId),
                    agentName: text(item.agentName),
                    ...(item.replyTo ? { replyTo: text(item.replyTo) } : {}),
                  }
                : {}),
            },
          ]
        : [],
    ),
    runs: list(answer.runs).flatMap((item) => {
      const state = RUN_STATES.find((one) => one === item?.state)

      return state ? [{ messageId: text(item.messageId), agentId: text(item.agentId), state }] : []
    }),
    guidance: guidance
      ? {
          at: text(guidance.at),
          what: guidance.what === 'rules' ? 'rules' : 'instructions',
          name: text(by?.name),
        }
      : null,
    joined: list(answer.joined).map((item) => ({ at: text(item?.at), name: text(item?.name) })),
    opened: text(answer.opened) || null,
    cited: (Array.isArray(answer.cited) ? answer.cited : []).filter(
      (id): id is string => typeof id === 'string',
    ),
  }
}
