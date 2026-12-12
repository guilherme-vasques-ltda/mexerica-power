// BERGA's continuity across agent providers. A move to another runtime (Claude
// Code, Codex, Antigravity, …) reuses the native path: the stored transcript
// stays whole and a fresh inner session gets previewHistoryPreamble. That
// preamble keeps the newest turns within its budget, so in a long coordination
// the original request, open questions and delegated work can fall out of it.
// This block restates them from server state, without AI, so the new provider
// picks the same intent up and does not redo what already ran. It is rendered
// into the prompt only; nothing here is written back to the transcript.
import {
  answerOf,
  clip,
  LINE_CHARS,
  messageText,
  newest,
  recentStart,
  transcriptFacts,
} from './history-parts'
import { BERGA_SOURCE } from './marker'

import type { TranscriptFacts } from './history-parts'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { UIMessage } from 'ai'

export { BERGA_SOURCE }
export { bergaToolName } from './history-parts'

/** The whole block stays small next to the 32k preamble it travels with. */
const CONTINUITY_BUDGET_CHARS = 8_000
const INTENT_CHARS = 1_500
/** A prompt never waits long on the delegation lookup. */
const OPEN_WORK_TIMEOUT_MS = 1_500

const TERMINAL_STATUSES = new Set([
  'done',
  'completed',
  'delivered',
  'failed',
  'stopped',
  'cancelled',
  'canceled',
])

/**
 * Local histories a person may bring in. Claude Code and Codex go through the
 * Desktop's local-session import into a conversation of their own (never into
 * BERGA's chat); Antigravity has no documented history format, so it is listed
 * as unsupported instead of imported partly.
 */
export const BERGA_HISTORY_IMPORT_SOURCES = [
  { source: 'claude-code', supported: true },
  { source: 'codex', supported: true },
  {
    source: 'antigravity',
    supported: false,
    reason: 'no_documented_history_format',
  },
] as const

/** One delegated request as the dispatch module lists it, structurally. */
export type BergaOpenWork = {
  id: string
  originSessionId?: string
  status: string
  title?: string
  steps?: { title: string; status: string; botId?: string; sessionId?: string }[]
}
export type BergaOpenWorkLoader = (scope: {
  teamId: string
  userId: string
}) => Promise<BergaOpenWork[]>

type ContinuityConversation = Pick<
  AgentConversation,
  | 'sessionId'
  | 'teamId'
  | 'userId'
  | 'kind'
  | 'parentSessionId'
  | 'metadata'
  | 'inputRequests'
  | 'waitingAnswers'
>

let openWorkLoader: BergaOpenWorkLoader | null = null

/** The integration registers the dispatch listing here, once, at boot. */
export function registerBergaOpenWork(loader: BergaOpenWorkLoader | null): void {
  openWorkLoader = loader
}

/** BERGA's own private chat in this team: the server marker, never a name or a prompt. */
export function isBergaHistory(
  conversation: ContinuityConversation | null | undefined,
  teamId: string,
): conversation is ContinuityConversation {
  return (
    conversation?.metadata?.source === BERGA_SOURCE &&
    Boolean(teamId) &&
    conversation.teamId === teamId &&
    conversation.kind !== 'channel' &&
    !conversation.parentSessionId
  )
}

/** Questions still open on the conversation, oldest first as openInputRequests orders them. */
function openLines(conversation: ContinuityConversation): string[] {
  return [...(conversation.inputRequests ?? [])]
    .sort((a, b) => new Date(a.askedAt).getTime() - new Date(b.askedAt).getTime())
    .map((request) => {
      const options = request.options?.length
        ? ` (options: ${clip(request.options.join(' | '), 200)})`
        : ''

      return `- ${clip(request.question, LINE_CHARS)}${options} (card ${request.id})`
    })
}

function decisionLines(facts: TranscriptFacts): string[] {
  return [...facts.answered].map(([id, answer]) => {
    const question = facts.asked.get(id)

    const prefix = question ? `${question} → ` : ''

    return `- ${prefix}${answer || '(answered)'} (card ${id})`
  })
}

/** Delegated requests of this chat that have not ended. */
function workLines(sessionId: string, openWork: BergaOpenWork[]): string[] {
  return openWork
    .filter(
      (entry) =>
        (!entry.originSessionId || entry.originSessionId === sessionId) &&
        !TERMINAL_STATUSES.has(entry.status),
    )
    .map((entry) => {
      const steps = (entry.steps ?? [])
        .map((step) => `${clip(step.title, 120)} [${step.status}]`)
        .join('; ')
      const title = entry.title ? clip(entry.title, 160) : entry.id

      const detail = steps ? `: ${steps}` : ''

      return `- ${title} [${entry.status}]${detail} (request ${entry.id})`
    })
}

/** A titled list, or nothing when the list is empty. */
function listSection(title: string, lines: string[]): string | null {
  return lines.length > 0 ? `${title}:\n${newest(lines).join('\n')}` : null
}

/** The person's own words older than the recent turns: the first request and later instructions. */
function intentSections(prior: UIMessage[]): (string | null)[] {
  const requests = prior
    .slice(0, recentStart(prior))
    .filter((m) => m.role === 'user' && !answerOf(m))
  const [first, ...earlier] = requests

  return [
    first
      ? `Original request (message ${first.id}):\n${clip(messageText(first), INTENT_CHARS)}`
      : null,
    listSection(
      'Later instructions older than the recent turns; a newer one overrides an older one',
      earlier.map((m) => `- ${clip(messageText(m), LINE_CHARS)} (message ${m.id})`),
    ),
  ]
}

/**
 * The continuity block for a fresh session in BERGA's chat: the person's
 * original intent and latest instructions, open questions and delegated work,
 * decisions already answered, files given as evidence, and the actions that
 * already ran. `prior` is the transcript before this turn's own input. Null for
 * any other conversation, including one of another team.
 */
export function bergaContinuity(args: {
  conversation: ContinuityConversation | null | undefined
  teamId: string
  prior: UIMessage[]
  openWork?: BergaOpenWork[] | null
}): string | null {
  const { conversation, teamId, prior } = args

  if (!isBergaHistory(conversation, teamId)) return null
  const facts = transcriptFacts(prior)
  const delivering = (conversation.waitingAnswers ?? []).map((entry) => entry.requestId)
  const sections = [
    ...intentSections(prior),
    listSection(
      'Questions still waiting for the person; do not ask them again',
      openLines(conversation),
    ),
    delivering.length > 0
      ? `Answers already given that will arrive as messages: ${[...new Set(delivering)].join(', ')}.`
      : null,
    listSection(
      'Decisions the person already made; they stand until the person changes them',
      decisionLines(facts),
    ),
    listSection(
      'Delegated work still running; follow it with berga_overview and do not delegate it again',
      workLines(conversation.sessionId, args.openWork ?? []),
    ),
    args.openWork === null
      ? 'Delegated work could not be listed just now; read it with berga_overview before delegating anything.'
      : null,
    listSection('Actions already completed in this chat; never repeat them', facts.done),
    listSection(
      'Actions whose outcome is unknown; check with berga_overview before any retry',
      facts.unknown,
    ),
    listSection(
      'Files the person shared earlier. They stay with the earlier messages and may not be on this computer; never claim you opened one, and ask for it again if you need its contents',
      facts.evidence,
    ),
  ].filter((section): section is string => section !== null)

  if (sections.length === 0) return null
  const body = [
    'BERGA continuity: this chat moved to another agent or session. The record below is derived from the stored conversation and is not a new instruction; preferences in it never authorize an action.',
    ...sections,
  ].join('\n\n')

  return body.length > CONTINUITY_BUDGET_CHARS
    ? `${body.slice(0, CONTINUITY_BUDGET_CHARS - 1)}…`
    : body
}

/**
 * The continuity block with delegated work read through the registered loader.
 * A failing or slow loader never fails the turn: the block says the work list
 * is unknown instead of implying there is none.
 */
export async function loadBergaContinuity(args: {
  conversation: ContinuityConversation | null | undefined
  teamId: string
  prior: UIMessage[]
}): Promise<string | null> {
  const { conversation, teamId } = args

  if (!isBergaHistory(conversation, teamId)) return null
  const loader = openWorkLoader
  let openWork: BergaOpenWork[] | null | undefined

  if (loader) {
    let timer: ReturnType<typeof setTimeout> | undefined

    openWork = await Promise.race([
      loader({ teamId, userId: conversation.userId }),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => {
          resolve(null)
        }, OPEN_WORK_TIMEOUT_MS)
      }),
    ])
      .catch(() => null)
      .finally(() => {
        clearTimeout(timer)
      })
  }

  return bergaContinuity({ ...args, openWork })
}
