import { mock } from 'bun:test'

import * as actual from '@/models'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/models', actual)

await mock.module('@/models', () => double)

export const useModels = makeInstaller<typeof actual>('@/models')
