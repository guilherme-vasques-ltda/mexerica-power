import { mock } from 'bun:test'

import * as actual from '@/mexerica/machine-memory/admission'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/mexerica/machine-memory/admission', actual)

await mock.module('@/mexerica/machine-memory/admission', () => double)
export const useMachineMemoryAdmission = makeInstaller<typeof actual>(
  '@/mexerica/machine-memory/admission',
)
