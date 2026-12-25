import { mock } from 'bun:test'

import * as actual from '@/lib/agent/plans'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/agent/plans', actual)

await mock.module('@/lib/agent/plans', () => double)

export const useAgentPlans = makeInstaller<typeof actual>('@/lib/agent/plans')
