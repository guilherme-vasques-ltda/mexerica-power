import { mock } from 'bun:test'

import * as actual from '@/lib/slack/installations'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/slack/installations', actual)

await mock.module('@/lib/slack/installations', () => double)

export const useSlackInstallations = makeInstaller<typeof actual>('@/lib/slack/installations')
