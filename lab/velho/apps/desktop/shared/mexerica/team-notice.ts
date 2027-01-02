// One short notice an administrator writes for everyone in the team (MEP-1794).
export type TeamNotice = { text: string; until: string; revision: string }
export type TeamNoticeState = { maxChars: number; notice: TeamNotice | null }
/** `seen` is the revision on screen, so another administrator's notice is never erased unseen. */
export type TeamNoticeDraft = { text: string; until: string; seen: string | null }

export type TeamNoticeWindowApi = {
  mexericaTeamNotice(teamId: string): Promise<TeamNoticeState>
  mexericaPublishTeamNotice(teamId: string, draft: TeamNoticeDraft): Promise<TeamNoticeState>
  mexericaRemoveTeamNotice(teamId: string, seen: string): Promise<TeamNoticeState>
}

export const teamNoticePath = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/notice`

/** Only the version this app knows; anything else reads as a server without notices. */
export function parseTeamNotice(value: unknown): TeamNoticeState {
  const answer = value as {
    version?: unknown
    maxChars?: unknown
    notice?: Partial<Record<keyof TeamNotice, unknown>> | null
  } | null

  if (answer?.version !== 1 || typeof answer.maxChars !== 'number')
    throw new Error('This server has no team notice.')
  const { notice, maxChars } = answer

  if (!notice) return { maxChars, notice: null }
  const { text, until, revision } = notice

  if (
    typeof text !== 'string' ||
    typeof revision !== 'string' ||
    typeof until !== 'string' ||
    Number.isNaN(Date.parse(until))
  )
    throw new Error('The team notice could not be read.')

  return { maxChars, notice: { text, until, revision } }
}

/** The end of the person's own day, that many days from now. */
export function noticeEnd(days: number, now = new Date()): string {
  const end = new Date(now)

  end.setDate(end.getDate() + days)
  end.setHours(23, 59, 59, 999)

  return end.toISOString()
}
