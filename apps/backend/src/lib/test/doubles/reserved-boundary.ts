import { mock } from 'bun:test'

import * as actual from '@/mexerica/reserved-bots/boundary'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/mexerica/reserved-bots/boundary', actual)

await mock.module('@/mexerica/reserved-bots/boundary', () => double)

export const useReservedBoundary = makeInstaller<typeof actual>('@/mexerica/reserved-bots/boundary')

/** A team with no reserved Bot: what suites written before the mode existed take for granted. */
export const noReservedBots = {
  teamsOf: async () => [],
  reservedRootOf: async () => null,
  assertRoomBelow: async () => undefined,
  observerMayReach: async () => true,
  sameBoundary: async () => true,
  insideProjectWall: async () => true,
  hiddenProjectBots: async () => [],
  projectBotOfSession: async () => null,
  projectLine: async () => null,
  reservedBoundaries: async () => new Map(),
  reservedViewFor: async () => ({ hide: [], roots: [] }),
}
