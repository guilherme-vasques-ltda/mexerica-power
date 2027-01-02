// Whether a skill found in a repository may come in, and what the person should know about it.
import {
  MAX_SKILL_UPLOAD_BYTES,
  validateSkillName,
  validateSkillRelativePath,
} from '@/lib/agent/skill-store/service'
import { findEmbeddedSecret } from '@/lib/secrets/scan'
import { skillNotes } from '@/mexerica/skill-validation/notes'
import { isAskable, scanProblem } from '@/mexerica/skill-validation/problem'
import { scanSkill, SKILL_SCAN_LIMITS } from '@/mexerica/skill-validation/scan'

import type { DiscoveredSkill } from './discover'
import type { GithubSkillCandidate } from './install'

// `files` is half of what one runtime bundle carries (MAX_RUNTIME_SKILL_FILES, 2,000
// for the built-in skills and all of a team's together). Past the bundle's limit the
// sync fails for the whole team, so one skill may not fill it on its own.
export const GITHUB_SKILL_LIMITS = { ...SKILL_SCAN_LIMITS, listed: 100 }

type Assessment = Pick<GithubSkillCandidate, 'problem' | 'warnings' | 'notes' | 'askable'>

export async function safePreviewLabels(labels: string[]): Promise<boolean> {
  if (labels.length === 0) return true
  const text = labels.join('\n')

  if (text.length > 32_000) return false
  try {
    return !(await findEmbeddedSecret(text, AbortSignal.timeout(250)))
  } catch {
    return false
  }
}

const fail = (code: string, message: string): Assessment => ({ problem: { code, message } })

export type Taken = { builtin: Set<string>; existing: Set<string> }

export function validPreviewName(name: string): boolean {
  if (name.length > 1024) return false

  try {
    return validateSkillName(name) === name
  } catch {
    return false
  }
}

export async function assess(skill: DiscoveredSkill, taken: Taken): Promise<Assessment> {
  const sizes = [...skill.files.values()].map((data) => data.byteLength)

  if (skill.malformed) return fail('malformed', 'SKILL.md needs a name and a description')
  if (!validPreviewName(skill.name)) return fail('invalid_name', 'Skill name is not valid')
  if (sizes.length > GITHUB_SKILL_LIMITS.files)
    return fail(
      'too_many_files',
      `Has ${sizes.length.toLocaleString('en-US')} files; a skill can have at most ${GITHUB_SKILL_LIMITS.files.toLocaleString('en-US')}`,
    )
  if (
    sizes.some((size) => size > MAX_SKILL_UPLOAD_BYTES) ||
    sizes.reduce((a, b) => a + b, 0) > GITHUB_SKILL_LIMITS.bytes
  )
    return fail('too_large', 'Skill is too large')
  for (const path of skill.files.keys()) {
    try {
      validateSkillRelativePath(path)
    } catch {
      return fail('unsafe_path', 'Skill has an unsupported file path')
    }
  }
  const result = await scanSkill(
    new Map([...skill.files].map(([path, data]) => [path, Buffer.from(data)])),
    { sourcePath: skill.path, readinessName: skill.name },
  )

  const askable = isAskable(result)

  if (result.outcome === 'pass' || askable) {
    if (!(await safePreviewLabels([skill.name]))) return { problem: scanProblem('incomplete') }
    if (taken.builtin.has(skill.name))
      return fail('reserved_name', 'A built-in skill uses this name')
    if (taken.existing.has(skill.name))
      return fail('exists', 'A skill with this name already exists')
  }
  const { warnings } = result
  const notes = skillNotes(skill.files, result)

  if (result.outcome === 'pass') return { problem: null, warnings, notes }
  if (result.reason === 'secret')
    return { ...fail('secret', 'Skill appears to contain a secret'), notes }
  if (result.reason === 'unsafe_path')
    return fail('unsafe_path', 'Skill has an unsupported file path')
  const problem = { ...scanProblem(result.outcome), reason: result.reason }

  return askable ? { problem, warnings, notes, askable } : { problem, notes }
}
