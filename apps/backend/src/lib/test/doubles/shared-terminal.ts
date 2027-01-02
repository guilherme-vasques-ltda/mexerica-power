import { mock } from 'bun:test'

import * as actual from '@/mexerica/computer-access/shared-terminal'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/mexerica/computer-access/shared-terminal', actual)

await mock.module('@/mexerica/computer-access/shared-terminal', () => double)

export const useSharedTerminal = makeInstaller<typeof actual>(
  '@/mexerica/computer-access/shared-terminal',
)

/** The person manages the computer, or it is their own: what most suites take for granted. */
export const ownTerminal = { terminalIsClosed: async () => false }
