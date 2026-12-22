// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { encoderStatus } from '@/mexerica/memory-hybrid/encoder'

import { resolveRecordsProvider } from './records-wire'

export { preferences, updatePreferences } from '@/mexerica/memory-control/settings'

/** Search by meaning in this process: a status only, never the installation path. */
export const semanticStatus = () => encoderStatus(config.memoryEncoderDir)

export const shelfLife = () => resolveRecordsProvider()?.provider.records?.shelfLifeDays

export function controls() {
  const surface = resolveRecordsProvider()?.provider.records?.controls

  if (!surface) throw new AppError(503, 'memory_unavailable', 'Memory review unavailable')

  return surface
}
