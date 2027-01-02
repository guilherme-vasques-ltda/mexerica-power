// What the server's check found in a skill that is about to come in. An older server sends no notes.
export type SkillNote = {
  code: string
  path: string
  line?: number
  text?: string
}

/** The part of an install preview the verdict is made from. */
export type CheckedSkill = {
  name: string
  problem: { code: string; message: string; reason?: string } | null
  notes?: SkillNote[]
  /** The problem is one the person may accept. */
  askable?: boolean
}

export type SkillVerdict = 'ok' | 'attention' | 'refused'

/** Findings about what a skill does to the person; the check also tells how it is written. */
const ABOUT_SAFETY = new Set([
  'overrides_instructions',
  'hides_from_user',
  'skips_approval',
  'remote_instructions',
  'runs_remote_code',
  'encoded_code',
  'sends_credentials',
  'erases_files',
  'stays_active',
  'invisible_characters',
  'lookalike_link',
  'restricted_licence',
])

/** The warnings an upload answers with, as notes of the whole skill. */
export const safetyNotes = (codes: readonly string[]): SkillNote[] =>
  codes.filter((code) => ABOUT_SAFETY.has(code)).map((code) => ({ code, path: 'SKILL.md' }))

const REFUSED_FOR_SAFETY = ['scan_blocked', 'scan_review', 'secret']

/** Null when the check says nothing about safety: a name already taken, or a server without notes. */
export function verdictOf({ problem, notes, askable }: CheckedSkill): SkillVerdict | null {
  if (problem && !askable) return REFUSED_FOR_SAFETY.includes(problem.code) ? 'refused' : null
  if (problem || notes?.length) return 'attention'

  return notes ? 'ok' : null
}

export const canInstall = ({ problem, askable }: CheckedSkill) => !problem || askable === true

/** The names, among the chosen ones, whose problem the person is accepting. */
export const acceptedNames = (skills: readonly CheckedSkill[], chosen: readonly string[]) =>
  skills.filter((skill) => skill.askable && chosen.includes(skill.name)).map(({ name }) => name)

export function parseSkillNotes(value: unknown): SkillNote[] | undefined {
  if (!Array.isArray(value)) return undefined

  return value.flatMap((item: Partial<SkillNote> | null) =>
    typeof item?.code === 'string' && typeof item.path === 'string'
      ? [
          {
            code: item.code,
            path: item.path,
            ...(typeof item.line === 'number' && { line: item.line }),
            ...(typeof item.text === 'string' && { text: item.text }),
          },
        ]
      : [],
  )
}
