import { mock } from 'bun:test'

import * as actual from '@/mexerica/voice/relay/engine-list'

import { buildDouble, makeInstaller } from '../double-registry'

/** The real list, as it ships: snapshotted before the registration below. */
export const real = { ...actual }

const double = buildDouble('@/mexerica/voice/relay/engine-list', actual)

await mock.module('@/mexerica/voice/relay/engine-list', () => double)

export const useVoiceEngineList = makeInstaller<typeof actual>('@/mexerica/voice/relay/engine-list')
