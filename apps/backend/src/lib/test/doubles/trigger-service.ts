import { mock } from 'bun:test'

import * as actual from '@/lib/agent/trigger-service'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/agent/trigger-service', actual)

await mock.module('@/lib/agent/trigger-service', () => double)

export const useTriggerService = makeInstaller<typeof actual>('@/lib/agent/trigger-service')
