import { t } from '../../i18n/index.ts'
import { skillReasonText } from '../skill-verdict/reasons.ts'

import type { AnalyzedSkill, SkillProblem } from '../../../shared/mexerica/skill-checkup.ts'

export type Kind = SkillProblem['kind']
export type Row = { name: string; problem: SkillProblem }
/** What the row offers: `open` shows the skill, the others open a dialog or its missing file. */
export type Repair = 'remove' | 'where' | 'upload' | 'choose' | 'describe' | 'open'

const NO_DESCRIPTION = ['missing_frontmatter', 'missing_name', 'missing_description']

/** One row per thing to do. Two findings a person reads as the same are one. */
export function rowsOf(skills: readonly AnalyzedSkill[], kind: Kind): Row[] {
  return skills.flatMap(({ name, problems }) => {
    const said = new Set<string>()

    return problems.flatMap((problem) => {
      const text = problemText(problem)

      if (problem.kind !== kind || said.has(text)) return []
      said.add(text)

      return [{ name, problem }]
    })
  })
}

export function problemText({ code, path, other }: SkillProblem): string {
  if (NO_DESCRIPTION.includes(code))
    return t('It is missing its name or description, and some AIs do not load it.')
  switch (code) {
    case 'missing_script':
      return t('It uses a file that did not come with it: {file}', { file: path ?? '' })
    case 'twin':
      return t('It looks like “{name}”, and the Agent may use the wrong one.', {
        name: other ?? '',
      })
    case 'invalid_frontmatter':
      return t('The top of SKILL.md has a mistake, and some AIs do not load it.')
    case 'name_too_long':
      return t('The name is too long, and Codex does not load it.')
    case 'not_delivered':
      return t('The check could not read it, so Agents do not use it.')
    case 'stopped':
      return t('Agents do not use this skill, as you or your team chose.')
    default:
      return skillReasonText(code)
  }
}

export function repairOf(
  { kind, code, path, line }: SkillProblem,
  can: { canEdit: boolean; canDelete: boolean },
): Repair {
  if (kind === 'twin') return can.canDelete ? 'choose' : 'open'
  if (code === 'missing_script') return can.canEdit ? 'upload' : 'open'
  if (NO_DESCRIPTION.includes(code)) return can.canEdit ? 'describe' : 'open'
  if (!path || !line) return 'open'

  return can.canEdit && /\.(?:md|mdx|txt)$/iu.test(path) ? 'remove' : 'where'
}

export function repairText(repair: Repair): string {
  switch (repair) {
    case 'remove':
      return t('Take out this passage')
    case 'where':
      return t('See where')
    case 'upload':
      return t('Send the file')
    case 'choose':
      return t('Keep one of them')
    case 'describe':
      return t('Write description')
    case 'open':
      return t('Open')
  }
}
