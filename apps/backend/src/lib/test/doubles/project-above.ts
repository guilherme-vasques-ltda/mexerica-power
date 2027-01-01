import { mock } from 'bun:test'

import * as actual from '@/mexerica/projects/vault/above'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/mexerica/projects/vault/above', actual)

await mock.module('@/mexerica/projects/vault/above', () => double)

export const useProjectAbove = makeInstaller<typeof actual>('@/mexerica/projects/vault/above')
