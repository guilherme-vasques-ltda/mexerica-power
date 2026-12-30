// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { listSkillRecords } from '@/lib/agent/skill-store/metadata'

import type { SkillRecord } from '@/lib/agent/skill-store/metadata'

export function archiveVersion(record?: SkillRecord | null): string {
  return [record?.revision ?? 0, record?.archive?.mutationId ?? ''].join(':')
}

export async function archivedSkillNames(scope: string, names: string[]): Promise<Set<string>> {
  const records = await listSkillRecords(scope, names)

  return new Set(records.filter((record) => record.archive?.archived).map((record) => record.name))
}
