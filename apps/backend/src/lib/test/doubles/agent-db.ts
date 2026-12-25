import { mock } from 'bun:test'

import * as actual from '@/lib/agent/db'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/agent/db', actual)

await mock.module('@/lib/agent/db', () => double)

export const useAgentDb = makeInstaller<typeof actual>('@/lib/agent/db')
