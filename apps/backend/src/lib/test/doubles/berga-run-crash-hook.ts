import { mock } from 'bun:test'

import * as actual from '@/mexerica/berga/run-crash-hook'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/mexerica/berga/run-crash-hook', actual)

await mock.module('@/mexerica/berga/run-crash-hook', () => double)

export const useBergaRunCrashHook = makeInstaller<typeof actual>('@/mexerica/berga/run-crash-hook')
