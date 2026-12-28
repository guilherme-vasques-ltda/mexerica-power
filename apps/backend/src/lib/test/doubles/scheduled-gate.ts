import { mock } from 'bun:test'

import * as actual from '@/mexerica/scheduled-gate'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/mexerica/scheduled-gate', actual)

await mock.module('@/mexerica/scheduled-gate', () => double)

export const useScheduledGate = makeInstaller<typeof actual>('@/mexerica/scheduled-gate')
