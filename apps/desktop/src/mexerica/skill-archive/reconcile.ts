// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type {
  SkillArchiveChange,
  SkillArchiveResult,
  SkillArchiveStatus,
  SkillArchiveTarget,
} from '../../../shared/mexerica/skill-archive'

const BATCH_SIZE = 50

export async function runSkillArchive(
  archived: boolean,
  targets: SkillArchiveTarget[],
  change: (input: SkillArchiveChange) => Promise<{ results: SkillArchiveResult[] }>,
  status: (input: SkillArchiveStatus) => Promise<{ confirmed: string[] }>,
  active: () => boolean = () => true,
) {
  const applied = new Set<string>()
  const refused = new Set<string>()
  const unconfirmed = new Set<string>()

  for (let start = 0; start < targets.length && active(); start += BATCH_SIZE) {
    const batch = targets.slice(start, start + BATCH_SIZE)
    const operation = { archived, mutationId: crypto.randomUUID() }
    const receipt = await change({ ...operation, targets: batch }).catch(() => undefined)
    const result = new Map(receipt?.results.map((item) => [item.name, item.status]))
    const names = batch.flatMap(({ name }) => {
      switch (result.get(name)) {
        case 'applied':
          applied.add(name)

          return []
        case 'refused':
          refused.add(name)

          return []
        default:
          return [name]
      }
    })

    if (names.length === 0 || !active()) continue
    const confirmed = await status({ ...operation, names }).catch(() => undefined)
    const saved = new Set(confirmed?.confirmed)

    for (const name of names) (saved.has(name) ? applied : unconfirmed).add(name)
  }

  return { applied, refused, unconfirmed }
}
