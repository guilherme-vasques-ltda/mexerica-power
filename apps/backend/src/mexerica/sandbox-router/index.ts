/** A destination already authorized for this team, person and operation. */
export type SandboxCandidate = {
  id: string
  provider: string
  kind: 'personal' | 'stock' | 'nested' | 'boat' | 'instabox' | 'external'
  available: boolean
  capabilities: string[]
  hourlyUsd?: number
  latencyMs?: number
  /** Larger values win among otherwise equal destinations. */
  priority?: number
}

export type SandboxRequest = {
  mode: 'auto' | 'cheapest' | 'fastest' | 'private'
  targetId?: string
  requires: string[]
  maxHourlyUsd?: number
  cloudEnabled: boolean
  preferSandbox: boolean
}

const measured = (value: number | undefined): value is number =>
  value !== undefined && Number.isFinite(value) && value >= 0

function eligible(candidate: SandboxCandidate, request: SandboxRequest) {
  const { kind, hourlyUsd, latencyMs, capabilities } = candidate
  const own = kind === 'personal' || kind === 'stock' || kind === 'nested'

  if (!own && (!request.cloudEnabled || request.mode === 'private')) return false
  if (request.mode === 'fastest' && !measured(latencyMs)) return false
  if (request.mode === 'cheapest' && !measured(hourlyUsd)) return false
  if (
    request.maxHourlyUsd !== undefined &&
    (!measured(hourlyUsd) || hourlyUsd > request.maxHourlyUsd)
  )
    return false

  return (
    candidate.available && request.requires.every((capability) => capabilities.includes(capability))
  )
}

function rank(candidate: SandboxCandidate, request: SandboxRequest) {
  const { kind, priority } = candidate
  const sandbox = kind !== 'stock' && kind !== 'personal'
  const metric = request.mode === 'cheapest' ? candidate.hourlyUsd : candidate.latencyMs

  return [
    request.mode === 'fastest' || request.mode === 'cheapest' ? metric : 0,
    sandbox === request.preferSandbox ? 0 : 1,
    priority !== undefined && Number.isFinite(priority) ? -priority : 0,
  ] as const
}

/** Pure selection, never a reservation. An explicit target may be refused, never substituted. */
export function routeSandbox(
  candidates: SandboxCandidate[],
  request: SandboxRequest,
): SandboxCandidate | null {
  if (request.maxHourlyUsd !== undefined && !measured(request.maxHourlyUsd)) return null
  const counts = new Map<string, number>()

  for (const { id } of candidates) counts.set(id, (counts.get(id) ?? 0) + 1)

  const choices = candidates.filter(
    (candidate) =>
      candidate.id.trim() &&
      counts.get(candidate.id) === 1 &&
      (request.targetId === undefined || request.targetId === candidate.id) &&
      eligible(candidate, request),
  )

  choices.sort((a, b) => {
    const [measureA, preferenceA, priorityA] = rank(a, request)
    const [measureB, preferenceB, priorityB] = rank(b, request)

    return (
      (measureA ?? 0) - (measureB ?? 0) ||
      preferenceA - preferenceB ||
      priorityA - priorityB ||
      (a.id < b.id ? -1 : 1)
    )
  })

  return choices[0] ?? null
}
