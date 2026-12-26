// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import { personalSkillsScope, putSkillObjects } from '@/lib/agent/skill-store/service'

import type { BotBundleArchive } from './archive'
import type { ImportBatch, ImportItem } from './batch'
import type { ImportedBot } from './manifest'

export async function installPersonalSkills(
  batch: ImportBatch,
  item: ImportItem,
  source: ImportedBot,
  archive: BotBundleArchive,
) {
  for (const skill of source.skills) {
    // Namespaced packages never replace an unrelated personal or team skill.
    const suffix = createHash('sha256')
      .update(`${batch.digest}:${source.key}:${skill.key}`)
      .digest('hex')
      .slice(0, 12)
    const name = `import-${skill.key.slice(0, 32)}-${suffix}`
    const prefix = `${skill.directory}/`
    const writes = [...archive.files]
      .filter(([path]) => path.startsWith(prefix))
      .map(([path, bytes]) => ({
        key: `skills/${name}/${path.slice(prefix.length)}`,
        body: Buffer.from(bytes),
        contentType: null,
      }))
    const mutationId = createHash('sha256')
      .update(`${batch.id}:${item.key}:${skill.key}`)
      .digest('hex')

    await putSkillObjects(personalSkillsScope(batch.teamId, batch.userId), writes, {
      mutationId,
      actor: { userId: batch.userId, source: 'import', conversationId: item.sessionId },
    })
  }
}
