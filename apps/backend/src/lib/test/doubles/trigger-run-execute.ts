import { mock } from 'bun:test'

import * as actual from '@/routes/agent/trigger-run-execute'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/routes/agent/trigger-run-execute', actual)

await mock.module('@/routes/agent/trigger-run-execute', () => double)

export const useTriggerRunExecute = makeInstaller<typeof actual>(
  '@/routes/agent/trigger-run-execute',
)
