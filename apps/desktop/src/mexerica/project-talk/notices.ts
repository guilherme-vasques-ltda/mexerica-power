// What the person's own runs left to say. Only the latest run of each Agent counts: an old failure
// goes once the Agent is asked again.
import type { Talk, TalkMessage, TalkRun } from '../../../shared/mexerica/project-talk'

/** The latest run of each Agent; the server answers the newest first. */
export const latestRuns = (runs: readonly TalkRun[]): TalkRun[] => [
  ...new Map(runs.toReversed().map((run) => [run.agentId, run])).values(),
]

/** By message: the Agents to ask again, for a computer that was off or an AI to choose. */
export function noticesFor({ runs }: Talk) {
  const notices = new Map<string, { computer?: string[]; ai?: string[] }>()

  for (const { messageId, agentId, state } of latestRuns(runs)) {
    if (state === 'running' || state === 'done' || state === 'failed') continue
    const notice = notices.get(messageId) ?? {}
    const kind = state === 'no_computer' ? 'computer' : 'ai'

    notice[kind] = [...(notice[kind] ?? []), agentId]
    notices.set(messageId, notice)
  }

  return notices
}

type Row =
  | { at: number; key: string; message: TalkMessage }
  | { at: number; key: string; line: 'joined'; name: string }
  | { at: number; key: string; line: 'opened' }
  | { at: number; key: string; line: 'guidance'; guidance: NonNullable<Talk['guidance']> }

const time = (value: string) => Date.parse(value) || 0

/** Messages and lines in the order they happened. */
export function rowsOf({ messages, joined, opened, guidance }: Talk): Row[] {
  const rows: Row[] = [
    ...messages.map((message) => ({ at: time(message.createdAt), key: message.id, message })),
    ...joined.map(({ at, name }) => ({
      at: time(at),
      key: `joined:${at}:${name}`,
      line: 'joined' as const,
      name,
    })),
    ...(opened ? [{ at: time(opened), key: 'opened', line: 'opened' as const }] : []),
    ...(guidance
      ? [{ at: time(guidance.at), key: 'guidance', line: 'guidance' as const, guidance }]
      : []),
  ]

  return rows.toSorted((a, b) => a.at - b.at)
}
