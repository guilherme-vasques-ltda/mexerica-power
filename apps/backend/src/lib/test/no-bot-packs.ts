import { afterAll, beforeAll } from 'bun:test'

import { liveGuardDeps } from '@/mexerica/bot-packs/call-guard'
import { livePackDeps } from '@/mexerica/bot-packs/context'

/**
 * For a suite with no database that assembles a turn or calls a connected server: packs stay on, as
 * they ship, and its conversations are ones no pack applies to.
 */
export function useNoBotPacks() {
  const live = [liveGuardDeps, livePackDeps].map((deps) => ({ deps, source: deps.source }))

  beforeAll(() => {
    for (const { deps } of live) deps.source = () => Promise.resolve(null)
  })
  afterAll(() => {
    for (const { deps, source } of live) deps.source = source
  })
}
