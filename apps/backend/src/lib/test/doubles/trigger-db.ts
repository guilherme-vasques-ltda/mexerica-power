import { mock } from 'bun:test'

import * as actual from '@/lib/agent/trigger-db'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/agent/trigger-db', actual)

await mock.module('@/lib/agent/trigger-db', () => double)

export const useTriggerDb = makeInstaller<typeof actual>('@/lib/agent/trigger-db')
