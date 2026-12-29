import type { GithubSkillPreview } from '../../../shared/types/plan-types.ts'

type Locator = { source: string; name: string | null }
type RequestedSkill = 'missing' | 'ambiguous' | 'unavailable' | 'ready'

const COMMAND =
  /^npx[ \t]+skills[ \t]+add[ \t]+([^ \t]+)[ \t]+--skill[ \t]+([A-Za-z0-9][A-Za-z0-9._-]{0,127})$/
const GITHUB_PREFIX = /^(?:https?:\/\/)?(?:www\.)?github\.com\//
const SOURCE_PATH =
  /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}(?:\/[A-Za-z0-9._%~-]+)*\/?(?:#[A-Za-z0-9._/-]+)?$/

export function parsePastedSkillRequest(raw: string): Locator | null {
  const input = raw.trim()

  if (!/^npx[ \t]/i.test(input)) return { source: input, name: null }
  const match = COMMAND.exec(input)
  const source = match?.[1]
  const name = match?.[2]

  if (!source || !name || source.length > 500) return null
  const path = source.replace(/^github:/, '').replace(GITHUB_PREFIX, '')

  if (!SOURCE_PATH.test(path)) return null

  return { source, name }
}

/** Only select the exact, uniquely identified candidate from a complete preview. */
export function requestedSkill(preview: GithubSkillPreview, name: string): RequestedSkill {
  const matches = preview.skills.filter((skill) => skill.name === name)

  if (preview.truncated || matches.length > 1) return 'ambiguous'
  const skill = matches[0]

  if (!skill) return 'missing'
  if (skill.problem) return 'unavailable'
  if (skill.ambiguous !== false) return 'ambiguous'

  return 'ready'
}
