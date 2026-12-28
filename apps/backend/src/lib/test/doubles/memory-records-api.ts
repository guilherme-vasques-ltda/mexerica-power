import { mock } from 'bun:test'

import * as actual from '@/lib/agent/memory-native/records-api'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/agent/memory-native/records-api', actual)

await mock.module('@/lib/agent/memory-native/records-api', () => double)

export const useMemoryRecordsApi = makeInstaller<typeof actual>(
  '@/lib/agent/memory-native/records-api',
)
