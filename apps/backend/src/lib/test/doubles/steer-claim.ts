import { mock } from 'bun:test'

import * as actual from '@/mexerica/steer-claim'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/mexerica/steer-claim', actual)

await mock.module('@/mexerica/steer-claim', () => double)

export const useSteerClaim = makeInstaller<typeof actual>('@/mexerica/steer-claim')
