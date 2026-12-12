// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { resolveRecordsProvider } from '@/lib/agent/memory-slots/records-wire'

import type { MethodCandidate } from '@/lib/agent/memory-slots/types-records'

export async function listMethodCandidates(
  userId: string,
  teamId: string,
): Promise<MethodCandidate[]> {
  const controls = resolveRecordsProvider()?.provider.records?.controls

  return controls ? controls.candidates({ userId, teamId }) : []
}
