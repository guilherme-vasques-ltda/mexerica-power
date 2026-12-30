// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { encoderStatus } from '@/mexerica/memory-hybrid/encoder'

import { resolveRecordsProvider } from './records-wire'

export { preferences, updatePreferences } from '@/mexerica/memory-control/settings'

/** Search by meaning in this process: a status only, never the installation path. */
export const semanticStatus = () => encoderStatus(config.memoryEncoderDir)

export const shelfLife = () => resolveRecordsProvider()?.provider.records?.shelfLifeDays

/** Undefined when the provider has no review lists: the app then hides them. */
export const checks = (owner: { userId: string; teamId: string }) =>
  resolveRecordsProvider()?.provider.records?.controls?.checks(owner)

export function personalMessageMemory() {
  const resolved = resolveRecordsProvider()

  if (resolved?.providerId === 'native') return resolved.provider.records?.personalMessage
}

export function controls() {
  const surface = resolveRecordsProvider()?.provider.records?.controls

  if (!surface) throw new AppError(503, 'memory_unavailable', 'Memory review unavailable')

  return surface
}
