// Every skill a team or a person already has, checked again on this server: what asks for
// attention, which ones look repeated and which ones an AI leaves out. Nothing is changed here.
import { readScopeManifest } from '@/lib/agent/skill-store/sync'

import { scopeAlerts } from '../skill-alerts/store'
import { heldSkillNames } from '../skill-approval/gate'
import { approvedScopePackages } from '../skill-validation/delivery'
import { skillNotes } from '../skill-validation/notes'
import { refreshSkills } from '../skill-validation/refresh'
import { scanSkill, skillPackageDigest, SKILL_SCAN_POLICY } from '../skill-validation/scan'

import { readHeader } from './header'
import { findTwins } from './twins'

import type { SkillAlert } from '../skill-alerts/store'
import type { SkillNote } from '../skill-validation/notes'

export type SkillProblem = {
  kind: 'attention' | 'twin' | 'off'
  code: string
  path?: string
  line?: number
  text?: string
  /** The other skill of a pair. */
  other?: string
}
export type CheckedSkill = { name: string; problems: SkillProblem[] }

type Files = ReadonlyMap<string, Buffer>

/** Codex leaves out a skill whose name is longer. */
const LONGEST_NAME = 64
const WRITTEN_WRONG = new Set([
  'missing_frontmatter',
  'invalid_frontmatter',
  'missing_name',
  'missing_description',
])
const checked = new Map<string, { notes: SkillNote[]; problems: SkillProblem[] }>()
const MOST_KEPT = 1_000

/** A skill is checked again only when its files or the rules change. */
async function check(name: string, files: Files, digest: string) {
  const key = JSON.stringify([name, digest, SKILL_SCAN_POLICY])
  const known = checked.get(key)

  if (known) return known
  const scan = await scanSkill(files, { sourcePath: name })
  const problems = scan.warnings.flatMap(({ code, path }): SkillProblem[] => {
    if (code === 'missing_script') return [{ kind: 'attention', code, path }]

    return WRITTEN_WRONG.has(code) ? [{ kind: 'off', code }] : []
  })
  const result = { notes: skillNotes(files, scan), problems }

  // Out of time is about this moment, not about the skill.
  if (scan.outcome !== 'pass' && scan.reason === 'limit') return result
  if (checked.size >= MOST_KEPT) checked.delete(checked.keys().next().value!)
  checked.set(key, result)

  return result
}

function notDelivered(alert: SkillAlert | undefined): SkillProblem {
  if (!alert) return { kind: 'off', code: 'not_delivered' }
  if (alert.stopped) return { kind: 'attention', code: alert.reason }

  return { kind: 'off', code: 'stopped' }
}

async function problemsOf(name: string, files: Files, alerts: readonly SkillAlert[]) {
  const digest = skillPackageDigest(files)
  const { notes, problems } = await check(name, files, digest)
  const kept = alerts.find(
    (alert) => alert.name === name && alert.digest === digest && alert.decision === 'keep',
  )

  return [
    // What somebody already decided to keep is not asked again.
    ...notes
      .filter(({ code }) => code !== kept?.reason)
      .map((note): SkillProblem => ({ kind: 'attention', ...note })),
    ...problems,
    ...(name.length > LONGEST_NAME ? [{ kind: 'off', code: 'name_too_long' } as const] : []),
  ]
}

/** One that still waits for approval is left out: the approval page shows it. */
export async function checkUpSkills(scope: string): Promise<CheckedSkill[]> {
  const packages = await approvedScopePackages(scope, await refreshSkills([scope]))
  const [manifest, held, alerts] = await Promise.all([
    readScopeManifest(scope),
    heldSkillNames(scope),
    scopeAlerts(scope),
  ])
  const names = new Set(
    Object.keys(manifest?.objects ?? {}).flatMap((key) => key.split('/')[1] ?? []),
  )
  const skills: CheckedSkill[] = []

  for (const name of [...names].filter((one) => !held.has(one))) {
    const files = packages.get(name)

    skills.push({
      name,
      problems: files
        ? await problemsOf(name, files, alerts)
        : [notDelivered(alerts.find((alert) => alert.name === name))],
    })
  }
  const described = [...packages].map(([name, files]) => ({
    name,
    description: readHeader(files.get('SKILL.md')?.toString() ?? '')?.description ?? '',
  }))

  for (const { a, b } of findTwins(described))
    skills.find(({ name }) => name === a)?.problems.push({ kind: 'twin', code: 'twin', other: b })

  return skills.toSorted((x, y) => x.name.localeCompare(y.name))
}
