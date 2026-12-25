import { mock } from 'bun:test'

import * as actual from '@/lib/agent/db/channels'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/agent/db/channels', actual)

await mock.module('@/lib/agent/db/channels', () => double)

export const useDbChannels = makeInstaller<typeof actual>('@/lib/agent/db/channels')
