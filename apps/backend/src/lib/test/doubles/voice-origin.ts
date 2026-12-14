import { mock } from 'bun:test'

import * as actual from '@/mexerica/voice/relay/origin'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/mexerica/voice/relay/origin', actual)

await mock.module('@/mexerica/voice/relay/origin', () => double)

export const useVoiceOrigin = makeInstaller<typeof actual>('@/mexerica/voice/relay/origin')
