// What the check of this version would do to every installed skill, as counts only: no name, no
// team and no text. It reads the store and the records and writes nothing.
import { listSkillRecords } from '@/lib/agent/skill-store/metadata'
import { incompleteSkillPublications } from '@/lib/agent/skill-store/metadata-queries'
import { requireSkillsStore } from '@/lib/agent/skill-store/service/shared'
import { heldSkillNames } from '@/mexerica/skill-approval/gate'

import { groupSkillFiles, installedOutcome } from '../skill-validation/delivery'
import { exceedsSkillScanLimits, scanSkill, SKILL_SCAN_POLICY } from '../skill-validation/scan'
import { readSkillSnapshotObject } from '../skill-validation/store-snapshot'

type Counts = Record<string, number>

export type SkillCount = {
  policy: number
  scopes: number
  skills: number
  /** Not reaching Agents today for another reason: deleted, waiting for approval or half saved. */
  notInUse: number
  /** Passed when they were saved, and have a record of it. */
  recorded: number
  /** What happens to each skill in use, with the rule: `ask:active_image`. */
  outcomes: Counts
  /** How many skills have each warning that stops nothing. */
  warnings: Counts
  /** Could not be read from the store. */
  unread: number
}

const add = (counts: Counts, key: string) => {
  counts[key] = (counts[key] ?? 0) + 1
}

async function countScope(scope: string, total: SkillCount) {
  const s3 = requireSkillsStore(scope)
  const prefix = `${scope}/skills/`
  const objects = await s3.listUnderPrefix(prefix)
  const groups = Map.groupBy(objects, ({ key }) => key.slice(prefix.length).split('/')[0] ?? '')
  const names = [...groups.keys()]
  const records = new Map(
    (await listSkillRecords(scope, names)).map((record) => [record.name, record]),
  )
  const pending = await incompleteSkillPublications(
    scope,
    names.filter((name) => records.get(name)?.scan === undefined),
  )
  const held = await heldSkillNames(scope)

  for (const [name, entries] of groups) {
    const record = records.get(name)

    total.skills += 1
    if (
      record?.status === 'deleted' ||
      record?.scan === null ||
      pending.has(name) ||
      held.has(name) ||
      exceedsSkillScanLimits(entries.map((entry) => entry.size))
    ) {
      total.notInUse += 1
      continue
    }
    try {
      const read = []

      for (const entry of entries)
        read.push({
          relPath: entry.key.slice(prefix.length),
          content: await readSkillSnapshotObject(entry, s3.getObjectBody.bind(s3)),
        })
      const files = groupSkillFiles(read).get(name) ?? new Map<string, Buffer>()
      const scan = await scanSkill(files, { sourcePath: name })

      if (record?.scan && scan.digest && record.scan.digest !== scan.digest) {
        total.notInUse += 1
        continue
      }
      if (record?.scan) total.recorded += 1
      const reason = scan.outcome === 'pass' ? null : scan.reason
      const outcome = installedOutcome(reason, record)

      add(total.outcomes, reason ? `${outcome}:${reason}` : outcome)
      for (const code of new Set(scan.warnings.map((warning) => warning.code)))
        add(total.warnings, code)
    } catch {
      total.unread += 1
    }
  }
}

export async function countInstalledSkills(scopes: Iterable<string>): Promise<SkillCount> {
  const total: SkillCount = {
    policy: SKILL_SCAN_POLICY,
    scopes: 0,
    skills: 0,
    notInUse: 0,
    recorded: 0,
    outcomes: {},
    warnings: {},
    unread: 0,
  }

  for (const scope of scopes) {
    total.scopes += 1
    await countScope(scope, total)
  }

  return total
}
