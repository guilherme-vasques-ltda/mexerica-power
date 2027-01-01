import { mock } from 'bun:test'

import * as actual from '@/mexerica/plan-first/state'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/mexerica/plan-first/state', actual)

await mock.module('@/mexerica/plan-first/state', () => double)

export const usePlanFirst = makeInstaller<typeof actual>('@/mexerica/plan-first/state')

/** No conversation waits for a plan: what suites written before the option existed take for granted. */
export const noPlanFirst = { planFirstOf: async () => undefined }
