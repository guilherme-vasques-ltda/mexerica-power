import { directorHabit } from './director-habit'
import { clip } from './history-parts'

import type { buildExcerpt } from './autopilot-excerpt'
import type { DiagnosticCandidate } from './autopilot-gate'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

const TITLE_CHARS = 120

export function toCandidate(
  row: AgentConversation,
  parsed: NonNullable<ReturnType<typeof buildExcerpt>>,
  now: Date,
  messages: AgentMessage[],
): DiagnosticCandidate {
  const habitKey = directorHabit(row, messages)

  return {
    ...(habitKey ? { habitKey } : {}),
    sessionId: row.sessionId,
    ...(row.mexericaProjectId ? { projectId: row.mexericaProjectId } : {}),
    taskTitle: clip(row.title || 'Untitled', TITLE_CHARS),
    lastHumanMessageId: parsed.lastHumanMessageId,
    idleMinutes: Math.max(1, Math.floor((now.getTime() - row.lastActiveAt.getTime()) / 60_000)),
    interrupted: parsed.interruption.interrupted,
    ...(parsed.interruption.reason ? { interruptedReason: parsed.interruption.reason } : {}),
    excerpt: parsed.excerpt,
  }
}

export function sameTarget(
  live: DiagnosticCandidate | null,
  original: DiagnosticCandidate,
): live is DiagnosticCandidate {
  return !!live && live.habitKey === original.habitKey && live.projectId === original.projectId
}
