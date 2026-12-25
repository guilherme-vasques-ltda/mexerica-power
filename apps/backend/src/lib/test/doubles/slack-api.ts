import { mock } from 'bun:test'

import * as actual from '@/lib/slack/api'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/slack/api', actual)

await mock.module('@/lib/slack/api', () => double)

export const useSlackApi = makeInstaller<typeof actual>('@/lib/slack/api')
