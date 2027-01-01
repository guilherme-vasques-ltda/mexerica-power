import { mock } from 'bun:test'

import * as actual from '@/mexerica/vault-openings/turn'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/mexerica/vault-openings/turn', actual)

await mock.module('@/mexerica/vault-openings/turn', () => double)

export const useVaultOpeningsTurn = makeInstaller<typeof actual>('@/mexerica/vault-openings/turn')
