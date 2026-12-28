import { mock } from 'bun:test'

import * as actual from '@/lib/push/notify-entry'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/push/notify-entry', actual)

await mock.module('@/lib/push/notify-entry', () => double)

export const usePushNotify = makeInstaller<typeof actual>('@/lib/push/notify-entry')
