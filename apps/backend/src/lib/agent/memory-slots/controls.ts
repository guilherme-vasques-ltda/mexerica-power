// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'

import { resolveRecordsProvider } from './records-wire'

export { preferences, updatePreferences } from '@/mexerica/memory-control/settings'

export function controls() {
  const surface = resolveRecordsProvider()?.provider.records?.controls

  if (!surface) throw new AppError(503, 'memory_unavailable', 'Memory review unavailable')

  return surface
}
