// Shared by the main process and the screens, so it imports nothing.
// Installed skills the server's check no longer passes. Agents keep a skill until the person
// decides, except one that is harmful for certain, which the server stops. An old server
// answers 404 and nothing new shows.
export type SkillDecision = 'keep' | 'stop'

export type SkillAlert = {
  name: string
  /** The exact files the decision is about. */
  digest: string
  reason: string
  /** Stopped by the server; nobody can turn it back on as it is. */
  stopped: boolean
  decision: SkillDecision | null
}

export type SkillAlerts = { canDecide: boolean; alerts: SkillAlert[] }
export type SkillAlertNotice = SkillAlert & { id: string; teamId: string }

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

function parseAlert(value: unknown): SkillAlert | null {
  const entry = record(value)

  if (typeof entry?.name !== 'string' || typeof entry.digest !== 'string') return null

  return {
    name: entry.name,
    digest: entry.digest,
    reason: typeof entry.reason === 'string' ? entry.reason : '',
    stopped: entry.stopped === true,
    decision: entry.decision === 'keep' || entry.decision === 'stop' ? entry.decision : null,
  }
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

export function parseSkillAlerts(value: unknown): SkillAlerts {
  const entry = record(value)

  return {
    canDecide: entry?.canDecide === true,
    alerts: list(entry?.alerts).flatMap((item) => parseAlert(item) ?? []),
  }
}

export function parseSkillAlertNotices(value: unknown): SkillAlertNotice[] {
  return list(record(value)?.notices).flatMap((item) => {
    const entry = record(item)
    const alert = parseAlert(item)

    return alert && typeof entry?.id === 'string' && typeof entry.teamId === 'string'
      ? [{ ...alert, id: entry.id, teamId: entry.teamId }]
      : []
  })
}
