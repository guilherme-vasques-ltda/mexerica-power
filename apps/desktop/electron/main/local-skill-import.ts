// "Import from this computer": upload the skills the member picked and reviewed
// into the team or personal store, each under `skills/<name>/`. Every skill is
// resolved against what listLocalSkills found, checked against its review, and
// imported on its own, so one that is skipped or fails never stops the rest.
import { atlasErrorInfo } from '../atlas/error.ts'
import { teamSkillsGetObject, teamSkillsPutObject } from '../atlas.ts'

import { RUNTIME_BYTE_BUDGET, RUNTIME_FILE_BUDGET } from './local-setup-plan.ts'
import { recordReviewedLinks } from './local-setup-snapshot.ts'
import {
  listLocalSkills,
  matchesReview,
  MAX_SKILL_FILE_BYTES,
  readSkillFile,
  walkSkill,
} from './local-skills.ts'

import type { LocalSkillImportOutcome, LocalSkillPick } from '../../shared/types/app-types.ts'
import type { SkillScope } from '../atlas.ts'
import type { LocalSkillInfo } from './local-skills.ts'

const CONTENT_TYPES: Record<string, string> = {
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.sh': 'text/x-shellscript',
  '.txt': 'text/plain',
  '.yaml': 'application/yaml',
  '.yml': 'application/yaml',
}

function contentType(relPath: string): string | undefined {
  const dot = relPath.lastIndexOf('.')

  return dot === -1 ? undefined : CONTENT_TYPES[relPath.slice(dot).toLowerCase()]
}

/** Whether the target store has this skill: its SKILL.md, which an import writes last. */
async function inStore(teamId: string, scope: SkillScope | undefined, name: string) {
  try {
    await teamSkillsGetObject(teamId, `skills/${name}/SKILL.md`, scope)

    return true
  } catch (e) {
    if (atlasErrorInfo(e).code === 'skill_object_not_found') return false
    throw e
  }
}

const isAskable = (details: unknown) =>
  (details as { askable?: unknown } | undefined)?.askable === true

function warningCodes(saved: unknown): string[] {
  const { warnings } = (saved ?? {}) as { warnings?: { code?: unknown }[] }

  return Array.isArray(warnings) ? warnings.map(({ code }) => String(code)) : []
}

async function importOne(
  teamId: string,
  scope: SkillScope | undefined,
  skill: LocalSkillInfo,
  { reviewed, accepted }: LocalSkillPick,
): Promise<LocalSkillImportOutcome> {
  const outcome: LocalSkillImportOutcome = {
    id: skill.id,
    name: skill.name,
    status: 'imported',
    keys: [],
    tooLarge: [],
  }

  // Never overwrite a skill already in the store: importing is for new ones.
  if (await inStore(teamId, scope, skill.name))
    return { ...outcome, status: 'skipped', reason: 'name_taken' }
  const { entries, truncated } = await walkSkill(skill.path)

  // A partial skill would look imported while files the agent needs are missing.
  if (truncated) return { ...outcome, status: 'skipped', reason: 'incomplete' }
  // A link re-pointed since the review would upload a file the member never saw.
  if (!matchesReview(entries, reviewed)) return { ...outcome, status: 'failed', reason: 'changed' }
  const uploads = entries.filter((entry) => entry.size <= MAX_SKILL_FILE_BYTES)
  const tooLarge = entries.filter((entry) => entry.size > MAX_SKILL_FILE_BYTES)

  outcome.tooLarge = tooLarge.map((entry) => entry.relPath)
  if (
    uploads.length > RUNTIME_FILE_BUDGET ||
    uploads.reduce((sum, entry) => sum + entry.size, 0) > RUNTIME_BYTE_BUDGET
  ) {
    return { ...outcome, status: 'skipped', reason: 'too_large' }
  }
  // SKILL.md last: a skill whose upload stops partway is not in the store yet, so a
  // retry finishes it. One file in memory at a time, uploaded before the next is
  // read: the store versions each object anyway.
  const skillMd = (entry: { relPath: string }) => entry.relPath === 'SKILL.md'

  for (const entry of [...uploads.filter((e) => !skillMd(e)), ...uploads.filter(skillMd)]) {
    const key = `skills/${skill.name}/${entry.relPath}`
    const bytes = new Uint8Array(await readSkillFile(entry))

    try {
      const saved = await teamSkillsPutObject(
        teamId,
        key,
        {
          filename: entry.relPath.split('/').pop() ?? entry.relPath,
          bytes,
          contentType: contentType(entry.relPath),
        },
        scope,
        accepted ? skill.name : undefined,
      )

      // The answer to SKILL.md, sent last, is about the whole skill.
      if (skillMd(entry)) outcome.found = warningCodes(saved)
    } catch (e) {
      const { code, details } = atlasErrorInfo(e)

      // The store refuses a built-in skill's name on the first file, before any write.
      if (code === 'reserved_skill_name')
        return { ...outcome, status: 'skipped', reason: 'builtin' }
      if (code === 'scan_blocked' || code === 'scan_review' || code === 'scan_incomplete')
        return {
          ...outcome,
          status: 'failed',
          reason: code,
          ...(isAskable(details) && { askable: true }),
        }

      return { ...outcome, status: 'failed', reason: 'error' }
    }
    outcome.keys.push(key)
  }
  // The member reviewed these links, so this team's sync may follow them too.
  if (skill.source === 'claude') await recordReviewedLinks(teamId, skill, reviewed)

  return outcome
}

export async function importLocalSkills(
  teamId: string,
  scope: SkillScope | undefined,
  /** Skills `listLocalSkills` returned, with the files the member confirmed. */
  picks: readonly LocalSkillPick[],
): Promise<LocalSkillImportOutcome[]> {
  // Never take a directory the renderer names: the listing main just produced is
  // the whole allow-list, and each file is read where walkSkill resolved it.
  const skills = new Map((await listLocalSkills()).map((skill) => [skill.id, skill]))
  // Two local skills can share a name (Claude Code and Codex): only the first is tried.
  const taken = new Set<string>()
  const outcomes: LocalSkillImportOutcome[] = []

  for (const pick of picks) {
    const skill = skills.get(pick.id)
    const base = { id: pick.id, name: skill?.name ?? pick.id, keys: [], tooLarge: [] }

    if (!skill) outcomes.push({ ...base, status: 'failed', reason: 'missing' })
    else if (taken.has(skill.name))
      outcomes.push({ ...base, status: 'skipped', reason: 'name_taken' })
    else {
      const outcome = await importOne(teamId, scope, skill, pick).catch(
        (): LocalSkillImportOutcome => ({
          ...base,
          status: 'failed',
          reason: 'error',
        }),
      )

      taken.add(skill.name)
      outcomes.push(outcome)
    }
  }

  return outcomes
}
