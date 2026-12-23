import { mock } from 'bun:test'

import * as actual from '@/mexerica/bot-deletion/store'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/mexerica/bot-deletion/store', actual)

await mock.module('@/mexerica/bot-deletion/store', () => double)

export const useBotDeletion = makeInstaller<typeof actual>('@/mexerica/bot-deletion/store')
