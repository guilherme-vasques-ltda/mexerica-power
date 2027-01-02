// Analyze all: what the server found in the skills that are already here, and the repairs a person
// confirms. An old server does not announce it, and the Skills page shows nothing new.
export type SkillProblem = {
  kind: 'attention' | 'twin' | 'off'
  code: string
  path?: string
  line?: number
  text?: string
  /** The other skill of a pair. */
  other?: string
}
export type AnalyzedSkill = { name: string; problems: SkillProblem[] }
export type PassageTarget = { name: string; code: string; path: string }
/** Every place a repair would take out, and the exact files it is about. */
export type SkillPassages = { digest: string; passages: { line: number; text: string }[] }

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const KINDS = ['attention', 'twin', 'off'] as const

export const offersCheckup = (value: unknown): boolean => record(value)?.skillCheckup === 1

function parseProblem(value: unknown): SkillProblem[] {
  const entry = record(value)
  const kind = KINDS.find((one) => one === entry?.kind)

  if (!entry || !kind || typeof entry.code !== 'string') return []

  return [
    {
      kind,
      code: entry.code,
      ...(typeof entry.path === 'string' && { path: entry.path }),
      ...(typeof entry.line === 'number' && { line: entry.line }),
      ...(typeof entry.text === 'string' && { text: entry.text }),
      ...(typeof entry.other === 'string' && { other: entry.other }),
    },
  ]
}

export const parseCheckup = (value: unknown): AnalyzedSkill[] =>
  list(record(value)?.skills).flatMap((item) => {
    const entry = record(item)

    return typeof entry?.name === 'string'
      ? [{ name: entry.name, problems: list(entry.problems).flatMap(parseProblem) }]
      : []
  })
